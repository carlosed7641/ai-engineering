import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import * as dotenv from "dotenv";
dotenv.config();


const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// 1. Define el schema con Zod
const BugSchema = z.object({
  line: z.number(),
  description: z.string(),
  severity: z.enum(["high", "medium", "low"])
});

const ReviewSchema = z.object({
  bugs: z.array(BugSchema),
  approved: z.boolean(),
  score: z.number().min(0).max(10),
  summary: z.string()
});

// TypeScript infiere el tipo automáticamente del schema
type ReviewResult = z.infer<typeof ReviewSchema>;

function buildSystemPrompt(): string {
  return `Eres un experto en revisión de código TypeScript con 10 años de experiencia.

<instrucciones>
Analiza el código que te dan y detecta bugs, errores de tipos y problemas de seguridad.
Razona paso a paso antes de responder:
1. Lee el código completo
2. Identifica cada problema con su línea exacta
3. Evalúa la severidad de cada uno
4. Decide si el código puede aprobarse
5. Genera el JSON final

Responde ÚNICAMENTE con JSON válido.
NUNCA uses markdown. NUNCA agregues texto fuera del JSON.
</instrucciones>

<formato>
{
  "bugs": [
    {
      "line": number,
      "description": string,
      "severity": "high" | "medium" | "low"
    }
  ],
  "approved": boolean,
  "score": number entre 0 y 10,
  "summary": string de máximo 2 oraciones
}
Si no hay bugs retorna "bugs": []
</formato>

<ejemplo>
Input:
function sum(a, b) { return a + b }

Output:
{
  "bugs": [
    { "line": 1, "description": "Parámetros sin tipo TypeScript", "severity": "medium" },
    { "line": 1, "description": "Tipo de retorno no declarado", "severity": "low" }
  ],
  "approved": false,
  "score": 4,
  "summary": "La función carece de tipos TypeScript básicos. Requiere anotaciones antes de aprobarse."
}
</ejemplo>`;
}

function safeParseJSON(text: string): unknown {
  // Limpiar posible markdown que el modelo agregue
  const cleaned = text
    .replace(/```json\n?/g, "")
    .replace(/```\n?/g, "")
    .trim();

  return JSON.parse(cleaned);
}

async function getStructuredReview(code: string): Promise<ReviewResult> {
  const maxRetries = 3;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    console.log(`Intento ${attempt}/${maxRetries}`);

    const response = await client.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 1024,
      temperature: 0, // máxima predictibilidad para outputs estructurados
      system: buildSystemPrompt(),
      messages: [{ role: "user", content: `Revisa este código:\n\n${code}` }]
    });

    const text = response.content[0].type === "text"
      ? response.content[0].text : "";

    try {
      const parsed = safeParseJSON(text);
      const validated = ReviewSchema.safeParse(parsed);

      if (validated.success) {
        console.log("✅ Output válido");
        return validated.data;
      }

      // Zod encontró errores de estructura
      console.warn(`⚠️ Schema inválido en intento ${attempt}:`, validated.error.issues);

    } catch (e) {
      // JSON.parse falló
      console.warn(`⚠️ JSON inválido en intento ${attempt}:`, text);
    }
  }

  throw new Error("No se pudo obtener un output válido después de 3 intentos");
}

async function getStructuredReviewWithPrefill(code: string): Promise<ReviewResult> {
  const response = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 1024,
    temperature: 0,
    system: buildSystemPrompt(),
    messages: [
      { role: "user", content: `Revisa este código:\n\n${code}` },
      { role: "assistant", content: "{" } // ← prefill: el modelo continúa desde aquí
    ]
  });

  const text = "{" + (response.content[0].type === "text"
    ? response.content[0].text : "");

  const parsed = safeParseJSON(text);
  const validated = ReviewSchema.safeParse(parsed);

  if (!validated.success) {
    throw new Error("Output inválido: " + JSON.stringify(validated.error.issues));
  }

  return validated.data;
}

const codeToReview = `
function getUserById(users, id) {
  for (let i = 0; i <= users.length; i++) {
    if (users[i].id == id) return users[i];
  }
}

async function fetchData() {
  const data = await fetch('https://api.example.com/data')
  return data
}
`;

async function main() {
  const result = await getStructuredReview(codeToReview);

//   console.log(result);

  console.log("Bugs encontrados:", result.bugs.length);
  result.bugs.forEach(bug => {
    console.log(`  Línea ${bug.line} [${bug.severity}]: ${bug.description}`);
  });
  console.log("Aprobado:", result.approved);
  console.log("Score:", result.score + "/10");
  console.log("Resumen:", result.summary);
}

main();