// Pair-level regression set. Evaluate before any owner approval or generation.
import { discover } from "../../Frontend/src/core/memory/proposals.ts";
const related = [
  ["Notebook con batería agotada","Portátil sin carga eléctrica"],
  ["Backup de archivos","Respaldo de ficheros"],
  ["Olvidé la contraseña del correo","Perdí el password del email"],
  ["Ordenador sin sonido","Computadora sin audio"],
  ["Pantalla de laptop","Monitor del portátil"],
  ["Fallo de impresora","Error al imprimir"],
  ["Teléfono sin conexión inalámbrica","Celular sin wifi"],
  ["Mediana de matemáticas","Mediana en matemática"],
  ["Aurora y el informe","Equipo Aurora"],
  ["Teclado Zafiro","Zafiro pendiente"],
  ["Batería de móvil","Carga eléctrica del celular"],
  ["Estadística de ventas","Estadistica de ventas"],
  ["Copia de seguridad del ordenador","Backup de computadora"],
  ["Programación en Python","Python para programacion"],
  ["Imágenes del teléfono","Fotos del celular"],
  ["Calendario de citas","Agenda de reuniones"],
  ["Proteger la clave del wifi","Cambiar contraseña de red inalámbrica"],
  ["Guardar documento en carpeta","Almacenar fichero en directorio"],
  ["Revisión de frenos","Inspección de los frenos"],
  ["Reparar bicicleta","Arreglar bici"],
  ["Actualizar navegador","Instalar actualización del browser"],
  ["Conectar auriculares","Enlazar audífonos"],
  ["Fuga del grifo","Pérdida en la canilla"],
  ["Respaldo de documentos","Copia de seguridad de archivos"],
];
const unrelated = [
  ["Banco del parque","Banco de inversión"],
  ["Vela del barco","Vela de cumpleaños"],
  ["Carga del camión","Carga eléctrica de batería"],
  ["Ratón de laboratorio","Ratón inalámbrico"],
  ["Planta industrial","Planta del jardín"],
  ["Clave musical","Clave del correo"],
  ["Batería de cocina","Batería del celular"],
  ["Backup de fotos","Respaldo de silla"],
  ["Portátil de Carlos","Notebook de Julia"],
  ["Red de pesca","Red inalámbrica"],
  ["Capital de Francia","Capital financiero"],
  ["Copa de vidrio","Copa de fútbol"],
  ["Fallo judicial","Error de programación"],
  ["Estado de cuenta","Estado de ánimo"],
  ["Historia de Roma","Historia clínica"],
  ["Carta de restaurante","Carta postal"],
  ["Puente de piedra","Puente de guitarra"],
  ["Informe lunar","Informe de ventas"],
  ["Fecha de vuelo","Fecha de nacimiento"],
  ["Ordenador averiado","Receta de pan"],
  ["Pantalla del cine","Monitor de gimnasia"],
  ["Correo de Ana","Email de José"],
  ["Equipo de fútbol","Equipo electrónico"],
  ["Nota de piano","Nota de crédito"],
];
// Additional cases added after the vocabulary was frozen, without retuning.
const transfer = [
  ["Fotos en la carpeta","Imágenes en el directorio"],
  ["Error de sonido","Fallo del audio"],
  ["Actualizar el móvil","Actualización del celular"],
  ["Respaldo del correo","Backup del email"],
  ["Arreglar pantalla","Reparar monitor"],
  ["Archivos de mi laptop","Documentos de mi portátil"],
  ["Citas en el teléfono","Reuniones en el celular"],
  ["Imprimir una foto","Imagen en la impresora"],
  ["Almacenar contraseña","Guardar clave"],
  ["Conectar el ordenador","Enlazar la computadora"],
  ["Sin corriente en el hogar","Apagón en casa"],
  ["Costo de la gasolina","Precio de la nafta"],
  ["Borrar fotos","Eliminar imágenes"],
  ["Reiniciar el router","Apagar y encender el enrutador"],
  ["Proyecto Luna","Próxima entrega de Luna"],
  ["Consultar temperatura del procesador","Medir calor de la CPU"],
];
const controls = [
  ["Carpeta de clase","Directorio empresarial"],
  ["Reparar mi móvil","Vender el celular"],
  ["Puerto de carga","Puerto del litoral"],
  ["Clave del piano","Contraseña del banco"],
  ["Monitor de natación","Pantalla del televisor"],
  ["Cita literaria","Reunión vecinal"],
  ["Taller de pintura","Taller de mecánica"],
  ["Archivo penal","Documentos de identidad"],
  ["Problema del teclado","Solución de geometría"],
  ["Visitar Santiago de Chile","Llamar a Santiago Pérez"],
  ["Banco de sangre","Banco de pruebas"],
  ["Backup del portátil rojo de Luis","Respaldo de la notebook azul de Eva"],
  ["Foto del celular robado de Ana","Imágenes del teléfono nuevo de Juan"],
  ["Comprar un disco","Escuchar un disco"],
  ["Sesión de programación","Programación de televisión"],
  ["Depositar dinero","Pintar una pared"],
];
function measure(name,related,unrelated) {
  const errors=[];
  function count(rows, expected) {
    return rows.filter((texts,i)=>{
      const records=texts.map((intention,id)=>({id:String(id),intention,kind:"Conversación",memoryType:"episodic",memoryStatus:"confirmed"}));
      const predicted=discover(records,new Set()).length>0;
      if(predicted!==expected) errors.push([expected?"FN":"FP",i+1,texts]);
      return predicted;
    }).length;
  }
  const tp=count(related,true),fp=count(unrelated,false);
  console.log({name,tp,fp,tn:unrelated.length-fp,fn:related.length-tp,precision:tp/(tp+fp),recall:tp/related.length,falsePositiveRate:fp/unrelated.length});
  console.log(errors);
}
measure("desarrollo",related,unrelated);
measure("transferencia",transfer,controls);
measure("identidades", [
  ["Llamar a Rosa","Hablar con Rosa"],
  ["Viajar a Lima","Visitar Lima"],
  ["Portátil de Inés","Notebook de Inés"],
  ["Reparar cámara Delta","Cámara Delta en garantía"],
  ["Revisar el monitor Coral","Pantalla Coral"],
  ["Vivo en Córdoba","Llegar a Córdoba"],
  ["Visitar París","Paseo en París"],
  ["Hablé con Tomás","Llamé a Tomás"],
], [
  ["Visitar Rosario","Llamar a Rosario"],
  ["Viaje a Mercedes","Hablar con Mercedes"],
  ["Cámara Lima","Visitar Lima"],
  ["Llamar a Aurora","Equipo Aurora"],
  ["Computadora de Irene","Ordenador de Diego"],
  ["Celular de Inés","Teléfono de Paco"],
  ["Hablar con Mario Díaz","Hablar con Mario López"],
  ["Hotel en San José","Apartamento en San Pedro"],
]);

measure("nombres adicionales",[
  ["Llamar a Eva Ríos","Hablar con Eva Ríos"],
  ["Llegar a Santa Fe","Visitar Santa Fe"],
  ["Cámara de Julio Pérez","Reparar cámara de Julio Pérez"],
  ["Saludar a Andrés","Hablar con Andrés"],
],[
  ["Escribir a Alba Paz","Llamar a Alba Gil"],
  ["Visitar Santa Cruz","Viajar a Santa Clara"],
  ["Laptop de Sofía Ruiz","Notebook de Sofía Vera"],
  ["Llamar a Flor","Visitar Flor"],
  ["Hablar con Pablo del Río","Llamar a Pablo de León"],
  ["Equipo Victoria","Visitar Victoria"],
]);

measure("comprobación final",[
  ["Llamar a Diana del Mar","Hablar con Diana del Mar"],
  ["Viajar a Mar del Plata","Visitar Mar del Plata"],
  ["Cámara de Luis García","Reparar cámara de Luis García"],
  ["Vivo en Valencia","Visitar Valencia"],
],[
  ["Hablar con Rosa de la Fuente","Llamar a Rosa del Valle"],
  ["Visitar San Juan","Llegar a San Martín"],
  ["Ordenador de Emilia","Computadora de Gabriel"],
  ["Hablar con Victoria","Visitar Victoria"],
  ["Objeto Estrella","Llamar a Estrella"],
  ["Contacto Luis Fernández","Contacto Luis Campos"],
]);
