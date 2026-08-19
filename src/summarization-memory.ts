import Database from "better-sqlite3";
import Anthropic from "@anthropic-ai/sdk";
import * as readline from "readline";


import * as dotenv from "dotenv";
dotenv.config();

const db = new Database("agent-memory.db");
const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const MAX_MESSAGES = 10;

// Cargar historial de una sesión
function loadHistory(sessionId: string): { role: "user" | "assistant"; content: string }[] {
  return db.prepare(`
    SELECT role, content FROM messages 
    WHERE session_id = ? 
    ORDER BY created_at ASC
  `).all(sessionId) as { role: "user" | "assistant"; content: string }[];
}


async function summarizeHistory(
  history: { role: string; content: string }[]
): Promise<string> {
  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 500,
    messages: [{
      role: "user",
      content: `Resume esta conversación en máximo 3 oraciones, 
                conservando los datos importantes del usuario:
                ${JSON.stringify(history)}`
    }]
  });
  return response.content[0].type === "text" ? response.content[0].text : "";
}

function saveMessage(sessionId: string, role: string, content: string) {
  db.prepare(`
    INSERT INTO messages (session_id, role, content) 
    VALUES (?, ?, ?)
  `).run(sessionId, role, content);
}

async function chatWithSummarization(
  sessionId: string,
  userMessage: string
): Promise<string> {
  let history = loadHistory(sessionId);

  // Si el historial supera el límite → resumir
  if (history.length > MAX_MESSAGES) {
    console.log("⚡ Historial largo, resumiendo...");

    // Resumir todos menos los últimos 4 mensajes
    const toSummarize = history.slice(0, -4);
    const recentMessages = history.slice(-4);

    const summary = await summarizeHistory(toSummarize);

    // Limpiar historial viejo en DB y guardar resumen
    clearHistory(sessionId);
    saveMessage(sessionId, "user", `[Resumen de conversación anterior]: ${summary}`);
    saveMessage(sessionId, "assistant", "Entendido, continuemos.");

    for (const msg of recentMessages) {
        saveMessage(sessionId, msg.role, msg.content);
    }


    // Reconstruir historial: resumen + mensajes recientes
    history = [
      { role: "user",      content: `[Resumen]: ${summary}` },
      { role: "assistant", content: "Entendido, continuemos." },
      ...recentMessages
    ];
  }

  // Continuar normalmente
  history.push({ role: "user", content: userMessage });
  saveMessage(sessionId, "user", userMessage);

  const response = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 1024,
    system: "Eres un asistente experto en TypeScript.",
    messages: history
  });

  const assistantMessage = response.content[0].type === "text"
    ? response.content[0].text : "";

  saveMessage(sessionId, "assistant", assistantMessage);
  return assistantMessage;
}

// Helper para limpiar historial
function clearHistory(sessionId: string) {
  db.prepare("DELETE FROM messages WHERE session_id = ?").run(sessionId);
}

async function main() {
   const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
   console.log("Chat iniciado. Escribe 'salir' para terminar.\n");
 
   const ask = () => {
     rl.question("Tú: ", async (input) => {
       if (input.toLowerCase() === "salir") { rl.close(); return; }
       const response = await chatWithSummarization('carlos-session-2', input);
       console.log(`\nAsistente: ${response}\n`);
       ask();
     });
   };
 
   ask();
}

main();