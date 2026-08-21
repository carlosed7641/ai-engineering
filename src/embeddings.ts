import { createClient } from "@supabase/supabase-js";
import Anthropic from "@anthropic-ai/sdk";
import * as dotenv from "dotenv";
dotenv.config();

// @ts-ignore — el paquete no tiene tipos perfectos
import { pipeline } from "@xenova/transformers";

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_KEY!
);

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// El modelo se descarga la primera vez (~25MB) y se cachea localmente
let embedder: any = null;

async function getEmbedder() {
  if (!embedder) {
    console.log("⏳ Cargando modelo de embeddings (solo la primera vez)...");
    embedder = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
    console.log("✅ Modelo listo");
  }
  return embedder;
}

// Generar embedding local — 384 dimensiones, sin costo
async function generateEmbedding(text: string): Promise<number[]> {
  const model = await getEmbedder();
  const output = await model(text, { pooling: "mean", normalize: true });
  return Array.from(output.data) as number[];
}

// Guardar documento con embedding
async function saveDocument(
  content: string,
  metadata: Record<string, string> = {}
) {
  console.log(`📄 Procesando: "${content.slice(0, 50)}..."`);
  const embedding = await generateEmbedding(content);

  const { error } = await supabase
    .from("documents")
    .insert({ content, embedding, metadata });

  if (error) throw error;
  console.log("✅ Guardado en Supabase");
}

// Buscar documentos similares
async function searchDocuments(
  query: string,
  threshold = 0.5,
  limit = 3
) {
  console.log(`\n🔍 Buscando: "${query}"`);
  const queryEmbedding = await generateEmbedding(query);

  const { data, error } = await supabase.rpc("match_documents", {
    query_embedding: queryEmbedding,
    match_threshold: threshold,
    match_count: limit
  });

  if (error) throw error;
  return data;
}

// Prueba
async function main() {
  // Guardar documentos de prueba
//   await saveDocument(
//     "Para crear una cuenta ve a configuración y selecciona registro de usuario.",
//     { source: "manual", section: "onboarding" }
//   );
//   await saveDocument(
//     "El deployment se hace mediante GitHub Actions en la rama main.",
//     { source: "manual", section: "devops" }
//   );
//   await saveDocument(
//     "Los errores TypeScript TS2345 indican incompatibilidad de tipos.",
//     { source: "manual", section: "typescript" }
//   );

  // Buscar semánticamente
  const results = await searchDocuments("A que rama debo apuntar para hacer un deployment?");

  if (results.length === 0) {
    console.log("Sin resultados — prueba bajando el threshold");
    return;
  }

  results.forEach((r: any) => {
    console.log(`[${r.similarity.toFixed(2)}] ${r.content}`);
  });
}

main();