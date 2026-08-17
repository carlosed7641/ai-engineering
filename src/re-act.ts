import Anthropic from "@anthropic-ai/sdk";
import * as dotenv from "dotenv";
dotenv.config();

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Tools disponibles
const tools: Anthropic.Tool[] = [
  {
    name: "search_github_repos",
    description: "Busca repositorios en GitHub por término de búsqueda. Retorna una lista de repos con nombre, owner, stars y descripción.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Término de búsqueda, ej: 'typescript framework'" },
        sort: { type: "string", enum: ["stars", "forks", "updated"], description: "Criterio de ordenamiento" }
      },
      required: ["query"]
    }
  },
  {
    name: "get_github_user",
    description: "Obtiene información de un usuario de GitHub: nombre, bio, número de repos públicos, seguidores.",
    input_schema: {
      type: "object",
      properties: {
        username: { type: "string", description: "Username de GitHub" }
      },
      required: ["username"]
    }
  },
  {
    name: "get_user_repos",
    description: "Lista los repositorios públicos de un usuario de GitHub con nombre y stars.",
    input_schema: {
      type: "object",
      properties: {
        username: { type: "string" }
      },
      required: ["username"]
    }
  }
];

// Implementaciones reales con la API de GitHub
async function searchRepos(query: string, sort: string = "stars"): Promise<string> {
  const res = await fetch(`https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=${sort}&per_page=5`);
  const data = await res.json();
  const repos = data.items.map((r: any) => ({
    name: r.full_name,
    stars: r.stargazers_count,
    owner: r.owner.login,
    description: r.description
  }));
  return JSON.stringify(repos);
}

async function getGithubUser(username: string): Promise<string> {
  const res = await fetch(`https://api.github.com/users/${username}`);
  const data = await res.json();
  return JSON.stringify({
    username: data.login,
    name: data.name,
    public_repos: data.public_repos,
    followers: data.followers,
    bio: data.bio
  });
}

async function getUserRepos(username: string): Promise<string> {
  const res = await fetch(`https://api.github.com/users/${username}/repos?sort=stars&per_page=10`);
  const data = await res.json();
  const repos = data.map((r: any) => ({ name: r.name, stars: r.stargazers_count }));
  return JSON.stringify(repos);
}

// Ejecutor de tools
async function executeTool(name: string, input: Record<string, string>): Promise<string> {
  console.log(`  🔧 Ejecutando: ${name}`, input);

  switch (name) {
    case "search_github_repos":
      return await searchRepos(input.query, input.sort);
    case "get_github_user":
      return await getGithubUser(input.username);
    case "get_user_repos":
      return await getUserRepos(input.username);
    default:
      return JSON.stringify({ error: `Tool desconocida: ${name}` });
  }
}

// EL LOOP DE REACT — aquí está toda la magia
async function reactAgent(userMessage: string): Promise<string> {
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: userMessage }
  ];

  console.log(`\n🤖 Agente iniciado: "${userMessage}"\n`);

  let iteration = 0;
  const maxIterations = 10; // límite de seguridad para evitar loops infinitos

  while (iteration < maxIterations) {
    iteration++;
    console.log(`--- Iteración ${iteration} ---`);

    const response = await client.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 4096,
      tools,
      messages
    });

    console.log(`Stop reason: ${response.stop_reason}`);

    // El agente terminó — devolver respuesta final
    if (response.stop_reason === "end_turn") {
      const finalText = response.content
        .filter(b => b.type === "text")
        .map(b => (b as Anthropic.TextBlock).text)
        .join("");
      console.log(`\n✅ Agente terminó en ${iteration} iteración(es)\n`);
      return finalText;
    }

    // El agente quiere usar tools — ejecutarlas y continuar el loop
    if (response.stop_reason === "tool_use") {
      // Agregar respuesta del modelo al historial
      messages.push({ role: "assistant", content: response.content });

      // Ejecutar todas las tools que pidió
      const toolResults: Anthropic.ToolResultBlockParam[] = [];

      for (const block of response.content) {
        if (block.type === "tool_use") {
          const result = await executeTool(block.name, block.input as Record<string, string>);
          toolResults.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: result
          });
        }
      }

      // Agregar resultados al historial y volver a llamar al modelo
      messages.push({ role: "user", content: toolResults });
      // 🔄 El loop continúa — el modelo recibe los resultados y decide qué hacer
    }
  }

  return "El agente alcanzó el límite máximo de iteraciones.";
}

// Pruébalo con preguntas que requieren razonamiento encadenado
async function main() {
  const r1 = await reactAgent(
    "Busca el repo de TypeScript más popular en GitHub, dime quién es su owner y cuántos repos públicos tiene ese usuario"
  );
  console.log("Respuesta:", r1);
}

main();