import { GoogleGenAI, Type } from "@google/genai";
import type { QuizQuestion, Difficulty } from '../types';

if (!process.env.API_KEY) {
  throw new Error("API_KEY environment variable is not set");
}

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

const quizQuestionSchema = {
  type: Type.OBJECT,
  properties: {
    question: {
      type: Type.STRING,
      description: 'The quiz question in Hindi.'
    },
    options: {
      type: Type.ARRAY,
      description: 'An array of 4 possible answers in Hindi. One must be correct.',
      items: {
        type: Type.STRING
      }
    },
    answer: {
      type: Type.STRING,
      description: 'The correct answer in Hindi, which must be one of the strings from the options array.'
    },
    explanation: {
      type: Type.STRING,
      description: 'A brief, one or two sentence explanation in simple Hindi about why the answer is correct.'
    }
  },
  required: ['question', 'options', 'answer', 'explanation']
};


export const generateFullQuiz = async (topic: string, difficulty: Difficulty, count: number): Promise<QuizQuestion[]> => {
  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: `Generate ${count} unique, ${difficulty.toLowerCase()} difficulty multiple-choice quiz questions about "${topic}". The user has selected Hindi language, so the questions, options, answers, and explanations MUST be in Hindi. Provide one correct answer and three plausible but incorrect options for each question. For each question, also provide a brief, one or two sentence explanation in simple Hindi about why the answer is correct. Return the result as an array of JSON objects.`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: quizQuestionSchema
        },
        temperature: 0.8,
      },
    });

    const jsonText = response.text.trim();
    const quizData = JSON.parse(jsonText);

    if (!Array.isArray(quizData) || quizData.length === 0) {
      throw new Error("API did not return a valid array of questions.");
    }
    
    // Basic validation on the first question to be safe
    const firstQuestion = quizData[0];
    if (
        !firstQuestion.question || 
        !Array.isArray(firstQuestion.options) || 
        firstQuestion.options.length !== 4 || 
        !firstQuestion.answer ||
        !firstQuestion.options.includes(firstQuestion.answer) ||
        !firstQuestion.explanation
        ) {
      throw new Error("Invalid quiz question format received from API.");
    }

    return quizData as QuizQuestion[];

  } catch (error) {
    console.error("Error generating full quiz:", error);
    throw new Error("Failed to fetch a new quiz from the Gemini API.");
  }
};


interface VerificationResult {
  isIncorrect: boolean;
  userMessage: string;
}

export const verifyQuestion = async (quizQuestion: QuizQuestion): Promise<VerificationResult> => {
  const { question, options, answer } = quizQuestion;
  const prompt = `
    As a fact-checker, please analyze the following Hindi quiz question.
    Determine if the provided 'correct answer' is factually correct and if it is one of the provided options.
    Also, check if the other options are plausible but incorrect.

    Question: "${question}"
    Options: ${JSON.stringify(options)}
    Provided Correct Answer: "${answer}"

    First, in your analysis, determine if the question is valid.
    Then, respond in JSON format with two fields:
    1. "is_correct": a boolean (true if the question and answer are valid, false otherwise).
    2. "reasoning": a brief explanation in simple Hindi for your conclusion. For example, if it's correct, say "AI ने इस प्रश्न को सही पाया।". If it's incorrect, explain why (e.g., "दिया गया उत्तर गलत है, सही उत्तर ... है।").

    Your entire response must be only the JSON object.
  `;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            is_correct: { type: Type.BOOLEAN },
            reasoning: { type: Type.STRING }
          },
          required: ['is_correct', 'reasoning']
        },
        temperature: 0.2, 
      }
    });

    const jsonText = response.text.trim();
    const verification = JSON.parse(jsonText);

    if (typeof verification.is_correct !== 'boolean' || typeof verification.reasoning !== 'string') {
        throw new Error("Invalid verification format from API.");
    }

    return {
      isIncorrect: !verification.is_correct,
      userMessage: verification.reasoning,
    };
  } catch (error) {
    console.error("Error during question verification:", error);
    throw new Error("Failed to verify question with the Gemini API.");
  }
};