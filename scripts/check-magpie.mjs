import { writeFileSync } from "fs";
import { join } from "path";

/**
 * Health check y volcado de modelos activos en Magpie.
 * Consulta http://localhost:3425/v1/models, filtra los zombis y guarda
 * la lista completa en un archivo de texto local (models-magpie.txt).
 */

const MAGPIE_URL = process.env.MAGPIE_URL || "http://localhost:3425";

async function main() {
  console.log(`\n🔍 [Magpie Check] Conectando a ${MAGPIE_URL}/v1/models...`);
  
  let models = [];
  try {
    const res = await fetch(`${MAGPIE_URL}/v1/models`, {
      headers: { "Content-Type": "application/json" },
    });
    
    if (!res.ok) {
      console.warn(`⚠️ [Magpie Check] El servidor respondió con HTTP ${res.status}`);
      return;
    }
    
    const body = await res.json();
    const list = body.data || body.models || [];
    models = list.map((m) => (typeof m === "string" ? m : m.id)).filter(Boolean);
    
    console.log(`📦 [Magpie Check] Total de modelos devueltos por el gateway: ${models.length}`);
  } catch (err) {
    console.error(`❌ [Magpie Check] No se pudo conectar a Magpie:`, err.message);
    console.log(`💡 Asegurate de que 'magpie web' esté corriendo.`);
    return;
  }

  if (models.length === 0) {
    console.log(`⚠️ [Magpie Check] No se encontraron modelos en la respuesta.`);
    return;
  }

  // Filtrar modelos zombis o de cuota quemada conocida
  const healthy = models.filter((id) => {
    const lower = id.toLowerCase();
    if (lower.includes("opencode-zen-free") || lower.includes("mimo-v2.6-flash-free")) {
      return false;
    }
    return true;
  });

  // Guardar la lista completa en un archivo de texto en la raíz del proyecto
  const outPath = join(process.cwd(), "models-magpie.txt");
  writeFileSync(outPath, healthy.join("\n"), "utf-8");

  console.log(`✅ [Magpie Check] Modelos sanos filtrados: ${healthy.length} (de ${models.length} totales)`);
  console.log(`📄 [Magpie Check] Lista completa guardada con éxito en: ${outPath}`);
}

main().catch(console.error);
