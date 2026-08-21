import { createClient } from "@supabase/supabase-js";
import Anthropic from "@anthropic-ai/sdk";
import * as dotenv from "dotenv";
dotenv.config();

// @ts-ignore
import { pipeline } from "@xenova/transformers";

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_KEY!
);
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

let embedder: any = null;
async function getEmbedder() {
  if (!embedder) {
    embedder = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
  }
  return embedder;
}

async function generateEmbedding(text: string): Promise<number[]> {
  const model = await getEmbedder();
  const output = await model(text, { pooling: "mean", normalize: true });
  return Array.from(output.data) as number[];
}

// ─────────────────────────────────────────
// PASO 1 — Chunking
// ─────────────────────────────────────────
function chunkText(text: string, chunkSize = 500, overlap = 100): string[] {
  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    const end = Math.min(start + chunkSize, text.length);
    chunks.push(text.slice(start, end).trim());
    if (end === text.length) break;
    start += chunkSize - overlap;
  }

  return chunks.filter(c => c.length > 50); // descartar chunks muy pequeños
}

// ─────────────────────────────────────────
// PASO 2 y 3 — Indexar documento
// ─────────────────────────────────────────
async function indexDocument(
  text: string,
  metadata: Record<string, string> = {}
) {
  console.log("📄 Indexando documento...");
  const chunks = chunkText(text);
  console.log(`   ${chunks.length} chunks generados`);

  for (let i = 0; i < chunks.length; i++) {
    const embedding = await generateEmbedding(chunks[i]);

    const { error } = await supabase
      .from("documents")
      .insert({
        content: chunks[i],
        embedding,
        metadata: { ...metadata, chunk_index: String(i) }
      });

    if (error) throw error;
    console.log(`   ✅ Chunk ${i + 1}/${chunks.length} guardado`);
  }

  console.log("✅ Documento indexado completo\n");
}

// ─────────────────────────────────────────
// PASO 4 y 5 — Retrieval
// ─────────────────────────────────────────
async function retrieveContext(query: string, limit = 3) {
  const queryEmbedding = await generateEmbedding(query);

  const { data, error } = await supabase.rpc("match_documents", {
    query_embedding: queryEmbedding,
    match_threshold: 0.4,
    match_count: limit
  });

  if (error) throw error;
  return data as { content: string; similarity: number; metadata: any }[];
}

// ─────────────────────────────────────────
// PASO 6 y 7 — Generar respuesta con contexto
// ─────────────────────────────────────────
async function ragQuery(userQuestion: string): Promise<string> {
  console.log(`\n🔍 Query: "${userQuestion}"`);

  // Recuperar chunks relevantes
  const context = await retrieveContext(userQuestion);

  if (context.length === 0) {
    return "No encontré información relevante en los documentos para responder esa pregunta.";
  }

  console.log(`   ${context.length} chunks recuperados:`);
  context.forEach(c => console.log(`   [${c.similarity.toFixed(2)}] ${c.content.slice(0, 60)}...`));

  // Construir prompt con el contexto recuperado
  const contextText = context
    .map((c, i) => `[Fuente ${i + 1}]:\n${c.content}`)
    .join("\n\n");

  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 1024,
    system: `Eres un asistente que responde preguntas basándose ÚNICAMENTE 
             en el contexto proporcionado.
             
             <reglas>
             - Si la respuesta está en el contexto, respóndela citando la fuente: [Fuente N]
             - Si no está en el contexto, di explícitamente que no tienes esa información
             - Nunca inventes información que no esté en el contexto
             - Sé conciso y directo
             </reglas>`,
    messages: [{
      role: "user",
      content: `<contexto>
${contextText}
</contexto>

<pregunta>
${userQuestion}
</pregunta>`
    }]
  });

  return response.content[0].type === "text" ? response.content[0].text : "";
}

// ─────────────────────────────────────────
// PRUEBA — documento de ejemplo
// ─────────────────────────────────────────
const documentoEjemplo = `
Manual de usuario — Sistema de gestión de proyectos

Para crear un proyecto nuevo, ve al menú principal y selecciona "Nuevo Proyecto". 
Debes ingresar el nombre del proyecto, la fecha de inicio y asignar un responsable. 
El sistema enviará una notificación automática al responsable asignado.

Los usuarios tienen tres roles disponibles: Administrador, Editor y Viewer. 
El Administrador puede crear y eliminar proyectos. El Editor puede modificar tareas 
pero no eliminar proyectos. El Viewer solo puede consultar información sin modificarla.

Para restablecer tu contraseña, ve a la pantalla de login y selecciona 
"Olvidé mi contraseña". Recibirás un email con un enlace válido por 24 horas. 
Si el enlace expira, debes solicitar uno nuevo desde la misma pantalla.

El sistema realiza backups automáticos cada 24 horas a las 2:00 AM. 
Los backups se almacenan por 30 días. Para restaurar un backup específico, 
contacta al administrador del sistema con la fecha exacta que necesitas restaurar.
`;

async function main() {
  // Indexar el documento
  await indexDocument(documentoEjemplo, { source: "manual", version: "1.0" });

  // Hacer preguntas
  const r1 = await ragQuery("¿Cómo creo un proyecto nuevo?");
  console.log("\n💬 Respuesta:", r1);

  const r2 = await ragQuery("¿Qué diferencia hay entre Editor y Viewer?");
  console.log("\n💬 Respuesta:", r2);

  const r3 = await ragQuery("¿Cada cuánto se hacen los backups?");
  console.log("\n💬 Respuesta:", r3);

  // Pregunta que NO está en el documento
  const r4 = await ragQuery("¿Cuánto cuesta la licencia del sistema?");
  console.log("\n💬 Respuesta:", r4);
}

main();