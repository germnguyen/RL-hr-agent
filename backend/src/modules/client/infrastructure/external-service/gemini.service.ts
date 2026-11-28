import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import { candidatePrompt } from '../../../../shared/prompts/candiate.prompt';
import { aiAnalyzePrompt } from '../../../../shared/prompts/aiAnalyze.prompt';
import { interviewEmailPrompt } from '../../../../shared/prompts/interviewEmail.prompt';
import { IAIService } from '../../application/ports/services/ai.service';

dotenv.config();

const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

// Danh sách model free đã kiểm chứng trên Google AI Studio, ưu tiên tốc độ nhanh trước
const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite-preview',
  'gemini-flash-lite-latest',
  'gemini-3-flash-preview',
  'gemini-3.5-flash',
];

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const parseJsonResponse = (text: string): any => {
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  return JSON.parse(cleaned);
};

const generateWithRetry = async (contents: any, maxRounds = 2, delayMs = 2000): Promise<string | undefined> => {
  let lastError: unknown;

  for (let round = 1; round <= maxRounds; round++) {
    for (const model of GEMINI_MODELS) {
      try {
        const config: Record<string, any> = {
          responseMimeType: 'application/json',
        };
        if (model.startsWith('gemini-2.5')) {
          config.thinkingConfig = { thinkingBudget: 0 };
        }

        const response = await ai.models.generateContent({
          model,
          contents,
          config,
        });
        return response.text;
      } catch (err: any) {
        lastError = err;
        const status = err?.status || err?.error?.code || (err?.message?.includes('429') ? 429 : 500);

        if (status === 404 || status === 400) {
          console.warn(`[Gemini] Model ${model} không khả dụng (${status}). Chuyển model tiếp theo...`);
          continue;
        }

        if (status === 429 || status === 503) {
          console.warn(`[Gemini] Model ${model} quá tải/hết quota (${status}). Chuyển ngay sang model tiếp theo...`);
          continue;
        }

        throw err;
      }
    }

    if (round < maxRounds) {
      console.warn(`[Gemini] Hết vòng ${round}/${maxRounds}. Đợi ${delayMs / 1000}s rồi thử lại...`);
      await delay(delayMs);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('[Gemini] Đã thử hết các Model và số lần Retry nhưng vẫn thất bại toàn tập.');
};

export class GeminiService implements IAIService {
  public async extractCV(fileBuffer: any, mimeType: string): Promise<Record<string, any> | null> {
    try {
      const contents = [
        candidatePrompt,
        { inlineData: { data: fileBuffer.toString('base64'), mimeType } }
      ];

      const textResponse = await generateWithRetry(contents);
      return textResponse ? parseJsonResponse(textResponse) : null;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('Lỗi OCR và trích xuất dữ liệu CV:', msg);
      return null;
    }
  }

  public async analyzeCandidateWithJob(candidateData: any, jobData: any): Promise<Record<string, any> | null> {
    try {
      const contents = [
        aiAnalyzePrompt,
        JSON.stringify({ candidate: candidateData, job: jobData })
      ];

      const textResponse = await generateWithRetry(contents);
      return textResponse ? parseJsonResponse(textResponse) : null;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('Lỗi phân tích AI ứng viên:', msg);
      return null;
    }
  }

  public async generateInterviewEmail(
    input: Record<string, any>,
  ): Promise<{ subject: string; html: string } | null> {
    try {
      const contents = [
        interviewEmailPrompt.replace('{{INPUT_JSON}}', JSON.stringify(input)),
      ];

      const textResponse = await generateWithRetry(contents);
      if (!textResponse) return null;
      const parsed = parseJsonResponse(textResponse) as { subject?: string; html?: string };

      return {
        subject: String(parsed.subject ?? '').trim(),
        html: String(parsed.html ?? ''),
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('Lỗi gen email mời phỏng vấn:', msg);
      return null;
    }
  }
}