// Função do Netlify: recebe o pedido do site e conversa com a IA (Gemini).
// A chave fica só no servidor, nunca aparece no navegador.
const MODELO = process.env.GEMINI_MODEL || "gemini-3.8-flash";

const erro = (mensagem, status) => Response.json({ erro: mensagem }, { status });

export default async (req) => {
  if (req.method !== "POST") return erro("Método não permitido.", 405);

  const chave = process.env.GEMINI_API_KEY;
  if (!chave) return erro("A IA ainda não foi ativada neste site (falta a chave).", 500);
  const base = process.env.GOOGLE_GEMINI_BASE_URL || "https://generativelanguage.googleapis.com";

  let corpo;
  try { corpo = await req.json(); } catch { return erro("Pedido inválido.", 400); }
  const pedido = String(corpo?.pedido ?? "").slice(0, 3000);
  const material = String(corpo?.material ?? "").slice(0, 40000);
  if (!pedido.trim() && !material.trim()) return erro("Escreva o que quer aprender.", 400);

  const prompt = `Monte um plano de estudos em português do Brasil. Use o pedido e o material abaixo como conteúdo, respeitando prazos, cursos e horários citados. Não invente links.
Responda só com JSON: {"title":"","routine":"rotina semanal em 1 ou 2 frases","phases":["nome da fase"],"goals":[{"period":"Mês 1","text":""}],"schedule":[{"when":"Semana 1","tasks":[""]}]}
No máximo 6 fases, 12 metas e 26 itens de cronograma (agrupe semanas se o plano for longo), com até 4 tarefas cada.
PEDIDO: ${pedido}
MATERIAL: ${material}`;

  try {
    const r = await fetch(`${base}/v1beta/models/${MODELO}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": chave },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", thinkingConfig: { thinkingLevel: "low" } },
      }),
      signal: AbortSignal.timeout(55000),
    });
    if (r.status === 429) return erro("Limite de uso atingido. Tente mais tarde.", 429);
    if (!r.ok) {
      console.error("Gemini", r.status, await r.text());
      return erro("A IA não respondeu. Tente de novo em instantes.", 502);
    }
    const dados = await r.json();
    const texto = (dados.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought).map((p) => p.text ?? "").join("");
    const plano = JSON.parse(texto);
    if (!Array.isArray(plano.phases) || !Array.isArray(plano.goals) || !Array.isArray(plano.schedule)) throw new Error("formato");
    return Response.json(plano);
  } catch (e) {
    console.error(e);
    return erro("Não consegui criar o plano. Tente de novo.", 502);
  }
};

// Endereço da função e limite de pedidos por visitante (protege sua cota).
export const config = {
  path: "/api/plano",
  rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
