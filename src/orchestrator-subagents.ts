import Anthropic from "@anthropic-ai/sdk";
import * as dotenv from "dotenv";
dotenv.config();

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ─────────────────────────────────────────
// SUBAGENTES — cada uno tiene un rol único
// ─────────────────────────────────────────

async function reviewerAgent(code: string): Promise<string> {
  const response = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 1024,
    system: `Eres un experto en revisión de código TypeScript.
             Tu ÚNICA tarea es detectar bugs, errores y problemas de seguridad.
             Sé específico — indica el problema y en qué línea está.
             No sugieras mejoras de performance ni documentes. Solo bugs.`,
    messages: [{ role: "user", content: `Revisa este código:\n\n${code}` }]
  });
  return response.content[0].type === "text" ? response.content[0].text : "";
}

async function optimizerAgent(code: string): Promise<string> {
  const response = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 1024,
    system: `Eres un experto en performance de TypeScript.
             Tu ÚNICA tarea es identificar oportunidades de optimización.
             Enfócate en: complejidad algorítmica, memoria, operaciones innecesarias.
             No busques bugs ni documentes. Solo optimizaciones.`,
    messages: [{ role: "user", content: `Optimiza este código:\n\n${code}` }]
  });
  return response.content[0].type === "text" ? response.content[0].text : "";
}

async function documenterAgent(code: string): Promise<string> {
  const response = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 1024,
    system: `Eres un experto en documentación de TypeScript.
             Tu ÚNICA tarea es generar JSDoc para las funciones del código.
             No busques bugs ni optimizaciones. Solo documentación.`,
    messages: [{ role: "user", content: `Documenta este código:\n\n${code}` }]
  });
  return response.content[0].type === "text" ? response.content[0].text : "";
}

// ─────────────────────────────────────────
// ORQUESTADOR — coordina los subagentes
// ─────────────────────────────────────────

interface AnalysisResult {
  bugs: string;
  optimizations: string;
  documentation: string;
  summary: string;
}

async function orchestrator(code: string): Promise<AnalysisResult> {
  console.log("🎯 Orquestador iniciado\n");

  // Ejecutar los 3 subagentes EN PARALELO — son independientes entre sí
  console.log("⚡ Ejecutando subagentes en paralelo...");
  const [bugs, optimizations, documentation] = await Promise.all([
    reviewerAgent(code),
    optimizerAgent(code),
    documenterAgent(code)
  ]);
  console.log("✅ Los 3 subagentes terminaron\n");

  // El orquestador sintetiza los resultados con otra llamada al LLM
  console.log("📝 Sintetizando resultados...");
  const summaryResponse = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 512,
    system: `Eres un tech lead. Recibes el análisis de 3 especialistas 
             y produces un resumen ejecutivo conciso en máximo 3 oraciones.`,
    messages: [{
      role: "user",
      content: `
        BUGS ENCONTRADOS: ${bugs}
        OPTIMIZACIONES: ${optimizations}
        DOCUMENTACIÓN: ${documentation}
        
        Dame un resumen ejecutivo de la calidad de este código.
      `
    }]
  });

  const summary = summaryResponse.content[0].type === "text"
    ? summaryResponse.content[0].text : "";

  return { bugs, optimizations, documentation, summary };
}

// ─────────────────────────────────────────
// PRUEBA
// ─────────────────────────────────────────

const codeToAnalyze = `
function getUserData(users: any[], id: number) {
  for (let i = 0; i < users.length; i++) {
    if (users[i].id == id) {
      return users[i];
    }
  }
}

function calculateTotal(items: any[]) {
  let total = 0;
  for (let i = 0; i < items.length; i++) {
    total = total + items[i].price * items[i].quantity;
  }
  return total;
}
`;

async function main() {
  const result = await orchestrator(codeToAnalyze);

  console.log("🐛 BUGS:\n", result.bugs);
  console.log("\n⚡ OPTIMIZACIONES:\n", result.optimizations);
  console.log("\n📖 DOCUMENTACIÓN:\n", result.documentation);
  console.log("\n📊 RESUMEN EJECUTIVO:\n", result.summary);
}

main();