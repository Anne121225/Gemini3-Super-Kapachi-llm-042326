import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export async function* streamGemini(
  model: string,
  systemInstruction: string,
  contents: any,
  signal?: AbortSignal
) {
  try {
    const responseStream = await ai.models.generateContentStream({
      model: model || "gemini-2.0-flash-exp",
      contents: contents,
      config: {
        systemInstruction: systemInstruction,
      },
    });

    for await (const chunk of responseStream) {
      if (signal?.aborted) break;
      yield chunk.text;
    }
  } catch (error) {
    console.error("Gemini Stream Error:", error);
    yield `Error: ${error instanceof Error ? error.message : String(error)}`;
  }
}
