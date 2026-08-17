import Anthropic from "@anthropic-ai/sdk";
import * as dotenv from "dotenv";
dotenv.config();

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// PASO 1 — Definir las tools disponibles
const tools: Anthropic.Tool[] = [
  {
    name: "get_weather",
    description: "Obtiene el clima actual de una ciudad. Úsala cuando el usuario pregunte por el clima o temperatura de algún lugar.",
    input_schema: {
      type: "object",
      properties: {
        city: {
          type: "string",
          description: "Nombre de la ciudad, ej: Barranquilla, Bogotá, Medellín"
        },
        unit: {
          type: "string",
          enum: ["celsius", "fahrenheit"],
          description: "Unidad de temperatura"
        }
      },
      required: ["city"]
    }
  },
  {
    name: "get_github_repos",
    description: "Lista los repositorios públicos de un usuario de GitHub",
    input_schema: {
      type: "object",
      properties: {
        username: { type: "string", description: "Username de GitHub" }
      },
      required: ["username"]
    }
  },
];

// PASO 2 — Simular la ejecución de la tool
// En producción esto llamaría a una API real de clima
function executeWeatherTool(city: string, unit: string = "celsius"): string {
  const fakeData: Record<string, number> = {
    "barranquilla": 34,
    "bogotá": 14,
    "medellín": 22,
  };
  const temp = fakeData[city.toLowerCase()] ?? 20;
  return JSON.stringify({
    city,
    temperature: temp,
    unit,
    condition: "Parcialmente nublado",
    humidity: "78%"
  });
}

async function getRepos(userName: string): Promise<string>{
    const response = await fetch(`https://api.github.com/users/${userName}/repos`)
    const data = await response.json()

    return JSON.stringify(data)
}

// PASO 3 — El loop de tool use
async function chatWithTools(userMessage: string): Promise<string> {
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: userMessage }
  ];

  // Primera llamada — el modelo puede responder O pedir una tool
  const response = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 1024,
    tools,
    messages
  });

  console.log("Stop reason:", response.stop_reason);

  // Si el modelo quiere usar una tool
  if (response.stop_reason === "tool_use") {
    // Agregar la respuesta del modelo al historial
    messages.push({ role: "assistant", content: response.content });

    // Procesar cada tool que el modelo pidió
    const toolResults: Anthropic.ToolResultBlockParam[] = [];

    for (const block of response.content) {
      if (block.type === "tool_use") {
        console.log(`Ejecutando tool: ${block.name}`);
        console.log(`Parámetros:`, block.input);

        // Ejecutar la tool según su nombre
        let result = "";

        if (block.name === "get_weather") {
          const input = block.input as { city: string; unit?: string };
          result = executeWeatherTool(input.city, input.unit);
        }

        if (block.name === "get_github_repos") {
          const input = block.input as { username: string };
          result = await getRepos(input.username)
        }

        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id, // importante — conecta el resultado con la tool
          content: result
        });
      }
    }

    // Devolver los resultados al modelo
    messages.push({ role: "user", content: toolResults });

    // Segunda llamada — el modelo responde con los datos de la tool
    const finalResponse = await client.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 1024,
      tools,
      messages
    });

    return finalResponse.content[0].type === "text"
      ? finalResponse.content[0].text
      : "";
  }

  // Si el modelo respondió directamente sin usar tools
  return response.content[0].type === "text"
    ? response.content[0].text
    : "";
}

// Pruébalo
async function main() {
  console.log("--- Pregunta con tool ---");
  const r1 = await chatWithTools("¿Qué clima hace en Medellín? y dame los nombres de los repos publicos del usuario carlosed7641");
  console.log("Respuesta:", r1);

  // console.log("\n--- Pregunta sin tool ---");
  // const r2 = await chatWithTools("¿Cuál es la capital de Colombia?");
  // console.log("Respuesta:", r2);
}

main();