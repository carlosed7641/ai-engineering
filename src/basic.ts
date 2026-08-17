import Anthropic from "@anthropic-ai/sdk";
import * as dotenv from "dotenv";
import * as readline from "readline";
dotenv.config();

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Este array ES la memoria de la conversación
const history: { role: "user" | "assistant"; content: string }[] = [];

async function chat(userMessage: string): Promise<string> {
  // 1. Agregar mensaje del usuario al historial
  history.push({ role: "user", content: userMessage });

  // 2. Enviar TODO el historial en cada llamada
  const response = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 1024,
    system: "Eres un asistente experto en TypeScript y React.",
    messages: history
  });

  const assistantMessage = response.content[0].type === "text"
    ? response.content[0].text
    : "";

  // 3. Guardar respuesta del asistente en el historial
  history.push({ role: "assistant", content: assistantMessage });

  // 4. Monitorear tokens — el historial crece con cada turno
  console.log(`[Tokens — entrada: ${response.usage.input_tokens} | salida: ${response.usage.output_tokens}]`);

  return assistantMessage;
}

async function chatStream(userMessage: string): Promise<string> {
  history.push({ role: "user", content: userMessage });

  let fullResponse = "";

  // Usar stream() en lugar de create()
  const stream = await client.messages.stream({
    model: "claude-sonnet-4-6",
    max_tokens: 1024,
    system: "Eres un asistente experto en TypeScript y React.",
    messages: history
  });

  process.stdout.write("Asistente: ");

  // Cada chunk llega token por token
  for await (const chunk of stream) {
    if (
      chunk.type === "content_block_delta" &&
      chunk.delta.type === "text_delta"
    ) {
      process.stdout.write(chunk.delta.text); // imprime sin salto de línea
      fullResponse += chunk.delta.text;
    }
  }

  console.log("\n");

  // Al final puedes acceder al mensaje completo y usage
  const finalMessage = await stream.finalMessage();
  console.log(`[Tokens — entrada: ${finalMessage.usage.input_tokens} | salida: ${finalMessage.usage.output_tokens}]`);

  history.push({ role: "assistant", content: fullResponse });

  return fullResponse;
}

async function safeChat(userMessage: string): Promise<string> {
  try {
    const response = await client.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 1024,
      messages: [{ role: "user", content: userMessage }]
    });

    // Siempre verifica stop_reason
    if (response.stop_reason === "max_tokens") {
      console.warn("⚠️ Respuesta cortada — considera aumentar max_tokens");
    }

    return response.content[0].type === "text" ? response.content[0].text : "";

  } catch (error) {
    if (error instanceof Anthropic.APIError) {
      console.error(`Error API: ${error.status} — ${error.message}`);

      if (error.status === 429) {
        console.error("Rate limit alcanzado — espera un momento");
      }

      if (error.status === 401) {
        console.error("API key inválida");
      }
    }
    throw error;
  }
}

// CLI interactivo para probar la conversación
async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log("Chat iniciado. Escribe 'salir' para terminar.\n");

  const ask = () => {
    rl.question("Tú: ", async (input) => {
      if (input.toLowerCase() === "salir") { rl.close(); return; }
      const response = await chatStream(input);
      console.log(`\nAsistente: ${response}\n`);
      ask();
    });
  };

  ask();
}


main();