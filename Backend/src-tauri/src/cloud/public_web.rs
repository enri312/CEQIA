use dom_query::Document;
use reqwest::{header, redirect::Policy, Client, Url};
use std::net::{IpAddr, Ipv4Addr};
use std::time::Duration;

pub(super) const CAPABILITY: &str = "web.public.read";
pub(super) const RESPONSE_PREFIX: &str = "public-web:";
const MAX_BYTES: usize = 256 * 1024;
const MAX_TEXT: usize = 3_000;

pub(super) fn command_argument(message: &str) -> Option<&str> {
    let text = message.trim();
    let argument = text.strip_prefix("/leer-web")?;
    (argument.is_empty() || argument.starts_with(char::is_whitespace)).then(|| argument.trim())
}

pub(super) fn parse_url(argument: &str) -> Result<Url, String> {
    if argument.is_empty() || argument.len() > 2048 || argument.contains(char::is_whitespace) {
        return Err("Usá /leer-web seguido de un enlace HTTPS público.".into());
    }
    let mut url =
        Url::parse(argument).map_err(|_| "Ingresá un enlace HTTPS completo.".to_string())?;
    if url.scheme() != "https"
        || url.port_or_known_default() != Some(443)
        || !url.username().is_empty()
        || url.password().is_some()
        || !url.domain().is_some_and(|domain| {
            domain.contains('.')
                && !domain.ends_with('.')
                && !domain.ends_with(".localhost")
                && !domain.ends_with(".local")
        })
    {
        return Err("La consulta web requiere un dominio público HTTPS sin credenciales.".into());
    }
    url.set_fragment(None);
    Ok(url)
}

fn public_ipv4(ip: Ipv4Addr) -> bool {
    !matches!(
        ip.octets(),
        [0 | 10 | 127 | 224..=255, ..]
            | [100, 64..=127, ..]
            | [169, 254, ..]
            | [172, 16..=31, ..]
            | [192, 0, 0 | 2, _]
            | [192, 88, 99, _]
            | [192, 168, ..]
            | [198, 18 | 19, ..]
            | [198, 51, 100, _]
            | [203, 0, 113, _]
    )
}

pub(super) async fn read(url: &Url) -> Result<String, String> {
    let domain = url.domain().ok_or("Falta el dominio de la fuente.")?;
    let addresses = tokio::time::timeout(
        Duration::from_secs(3),
        tokio::net::lookup_host((domain, 443)),
    )
    .await
    .map_err(|_| "El dominio tardó demasiado en resolverse.")?
    .map_err(|_| "No se pudo resolver el dominio público.")?;
    let mut public = Vec::new();
    for address in addresses {
        if let IpAddr::V4(ip) = address.ip() {
            if !public_ipv4(ip) {
                return Err("La dirección del sitio no pertenece a la Internet pública.".into());
            }
            public.push(address);
        }
    }
    if public.is_empty() {
        return Err("El sitio debe ofrecer una dirección IPv4 pública.".into());
    }

    // Reuse the verified DNS answers for the connection and preserve TLS hostname checks.
    let client = Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .user_agent(concat!("Nyxia/", env!("CARGO_PKG_VERSION")))
        .resolve_to_addrs(domain, &public)
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|_| "No se pudo preparar la consulta web.")?;
    let mut response = client
        .get(url.clone())
        .header(header::ACCEPT, "text/html, text/plain")
        .send()
        .await
        .map_err(|_| "No se pudo consultar la página pública.")?;
    if response.status().is_redirection() {
        return Err("El sitio redirige a otra página. Usá la dirección final.".into());
    }
    if !response.status().is_success() {
        return Err(format!(
            "La página devolvió HTTP {}.",
            response.status().as_u16()
        ));
    }
    let is_html = match response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .map(|value| value.trim().to_ascii_lowercase())
        .as_deref()
    {
        Some("text/html") => true,
        Some("text/plain") => false,
        _ => return Err("La página debe devolver HTML o texto público.".into()),
    };
    if response
        .content_length()
        .is_some_and(|bytes| bytes > MAX_BYTES as u64)
    {
        return Err("La página supera los 256 KiB admitidos.".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "La lectura web se interrumpió.")?
    {
        if bytes.len() + chunk.len() > MAX_BYTES {
            return Err("La página supera los 256 KiB admitidos.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let text = std::str::from_utf8(&bytes).map_err(|_| "La página debe usar texto UTF-8.")?;
    excerpt(url, text, is_html)
}

fn excerpt(url: &Url, input: &str, is_html: bool) -> Result<String, String> {
    let (title, content) = if is_html {
        let document = Document::from(input);
        let title = document.select("title").text().to_string();
        document
            .select("script, style, noscript, template, iframe, nav, footer, aside, [hidden]")
            .remove();
        let main = document.select("main, [role=main]");
        let content = if main.exists() {
            main
        } else {
            document.select("body")
        };
        (title, content.formatted_text().to_string())
    } else {
        (String::new(), input.to_owned())
    };
    let title: String = title
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(160)
        .collect();
    let title = if title.is_empty() {
        url.domain().unwrap_or("Página pública")
    } else {
        &title
    };
    let content = content.trim();
    if content.is_empty() {
        return Err("La página no devolvió texto legible.".into());
    }
    let mut characters = content.chars();
    let excerpt: String = characters.by_ref().take(MAX_TEXT).collect();
    let suffix = if characters.next().is_some() {
        "\n\n[Extracto recortado]"
    } else {
        ""
    };
    Ok(format!("{title}\nFuente: {url}\n\n{excerpt}{suffix}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explicit_command_and_public_url_constraints() {
        assert_eq!(
            command_argument(" /leer-web\thttps://example.org "),
            Some("https://example.org")
        );
        assert_eq!(command_argument("/leer-web"), Some(""));
        assert_eq!(command_argument("/leer-webpage https://example.org"), None);
        for argument in [
            "http://example.org",
            "https://127.0.0.1",
            "https://[::1]",
            "https://user:secret@example.org",
            "https://example.org:8443",
            "https://machine.local",
            "https://example.org https://example.net",
        ] {
            assert!(parse_url(argument).is_err(), "{argument}");
        }
        assert_eq!(
            parse_url("https://example.org/#chapter").unwrap().as_str(),
            "https://example.org/"
        );
    }

    #[test]
    fn rejects_private_and_special_use_addresses() {
        for ip in [
            "127.0.0.1",
            "10.0.0.1",
            "169.254.169.254",
            "100.64.0.1",
            "192.168.1.1",
            "198.19.0.1",
            "192.0.2.1",
            "224.0.0.1",
        ] {
            assert!(!public_ipv4(ip.parse().unwrap()), "{ip}");
        }
        assert!(public_ipv4(Ipv4Addr::new(93, 184, 216, 34)));
    }

    #[test]
    fn html_excerpt_uses_visible_text_and_the_requested_source() {
        let url = parse_url("https://example.org/source").unwrap();
        let text = excerpt(
            &url,
            "<title>Prueba &amp; título</title><nav>navigation</nav><main><p>Texto visible</p><script>script_marker</script><div hidden>hidden_marker</div></main>",
            true,
        )
        .unwrap();
        assert_eq!(
            text,
            "Prueba & título\nFuente: https://example.org/source\n\nTexto visible"
        );
        assert!(excerpt(&url, &"a".repeat(MAX_TEXT + 1), false)
            .unwrap()
            .ends_with("[Extracto recortado]"));
    }
}
