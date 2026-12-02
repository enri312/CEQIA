export async function openDashboardDestination(evaluate, until, destination) {
  await evaluate('document.querySelector(".dashboard-entry")?.click()');
  const selector = JSON.stringify(`.dashboard-shortcut[data-destination="${destination}"]`);
  await until(() => evaluate(`Boolean(document.querySelector(${selector}))`), `acceso del Dashboard a ${destination}`);
  await evaluate(`document.querySelector(${selector}).click()`);
  await until(
    () => evaluate(`document.querySelector("#alice-page-outlet")?.dataset.route === ${JSON.stringify(destination)}`),
    `pantalla ${destination}`,
  );
}
