import Database from "better-sqlite3";
import Anthropic from "@anthropic-ai/sdk";

import * as dotenv from "dotenv";
dotenv.config();

const db = new Database("agent-memory.db");
const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Crear tabla si no existe
db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

// Guardar mensaje
function saveMessage(sessionId: string, role: string, content: string) {
  db.prepare(`
    INSERT INTO messages (session_id, role, content) 
    VALUES (?, ?, ?)
  `).run(sessionId, role, content);
}

// Cargar historial de una sesión
function loadHistory(sessionId: string): { role: "user" | "assistant"; content: string }[] {
  return db.prepare(`
    SELECT role, content FROM messages 
    WHERE session_id = ? 
    ORDER BY created_at ASC
  `).all(sessionId) as { role: "user" | "assistant"; content: string }[];
}

// Chat con memoria persistente
async function chatWithMemory(sessionId: string, userMessage: string): Promise<string> {
  // 1. Cargar historial de esta sesión desde la DB
  const history = loadHistory(sessionId);

  // 2. Agregar el nuevo mensaje
  history.push({ role: "user", content: userMessage });
  saveMessage(sessionId, "user", userMessage);

  // 3. Llamar al modelo con todo el historial
  const response = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 1024,
    system: "Eres un asistente experto en TypeScript.",
    messages: history
  });

  const assistantMessage = response.content[0].type === "text"
    ? response.content[0].text : "";

  // 4. Guardar respuesta en la DB
  saveMessage(sessionId, "assistant", assistantMessage);

  return assistantMessage;
}

// Pruébalo — cierra y vuelve a abrir el proceso, el historial persiste
async function main() {
  const sessionId = "carlos-session-1";

//   const r1 = await chatWithMemory(sessionId, "Mi stack es React y TypeScript");
//   console.log("R1:", r1);

  // Simula cerrar y reabrir la app — el historial sigue en la DB
  const r2 = await chatWithMemory(sessionId, "¿Cuál es mi stack?");
  console.log("R2:", r2); // "Tu stack es React y TypeScript"
}

main();