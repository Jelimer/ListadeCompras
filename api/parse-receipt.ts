import { GoogleGenAI, Type } from '@google/genai';

export const RECEIPT_EXTRACTION_PROMPT = `Analiza esta foto de un ticket, factura o comprobante de compra de supermercado o comercio.
Extrae con máxima precisión:
1. storeName: Nombre del supermercado o comercio (ej: "Carrefour", "Facor", "Supermercado Impulso", "La Reina", "Farmacity", etc.). Si no se distingue, usa "Comercio en Ticket".
2. storeAddress: Dirección del comercio si aparece en el ticket (o cadena vacía).
3. date: Fecha del comprobante en formato DD/MM/YYYY (si aparece, o la fecha de hoy).
4. receiptNumber: Número de ticket o factura si aparece (o cadena vacía).
5. items: Lista completa de cada producto comprado que figure en el ticket. Para cada producto:
   - name: Nombre limpio y legible del producto (corrige abreviaturas típicas de ticket fiscal argentino, ej: "LECH ENT SANCOR 1L" -> "Leche Entera Sancor 1L").
   - quantity: Cantidad comprada (número, por defecto 1).
   - unitPrice: Precio unitario del producto en números decimales (si el ticket muestra cantidad x precio unitario, usa ese precio unitario; si solo muestra el subtotal de la línea, divide por la cantidad).
   - lineTotal: Subtotal pagado por esa línea (quantity * unitPrice).
   - category: Categoría sugerida entre: "Lácteos", "Carnes", "Frutas y Verduras", "Panadería", "Despensa", "Bebidas", "Limpieza", "Cuidado Personal", "Congelados", "Mascotas" o "General".
6. total: Monto total final del ticket.`;

export const RECEIPT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    storeName: {
      type: Type.STRING,
      description: 'Nombre del supermercado o comercio donde se realizó la compra.',
    },
    storeAddress: {
      type: Type.STRING,
      description: 'Dirección física de la sucursal si figura en el ticket.',
    },
    date: {
      type: Type.STRING,
      description: 'Fecha de compra en formato DD/MM/YYYY.',
    },
    receiptNumber: {
      type: Type.STRING,
      description: 'Número de ticket o comprobante.',
    },
    items: {
      type: Type.ARRAY,
      description: 'Lista de productos extraídos del ticket con sus cantidades y precios.',
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: 'Nombre limpio del producto.' },
          quantity: { type: Type.NUMBER, description: 'Cantidad comprada.' },
          unitPrice: { type: Type.NUMBER, description: 'Precio unitario del producto.' },
          lineTotal: { type: Type.NUMBER, description: 'Subtotal de la línea.' },
          category: { type: Type.STRING, description: 'Categoría sugerida del producto.' },
        },
        required: ['name', 'quantity', 'unitPrice', 'lineTotal', 'category'],
      },
    },
    total: {
      type: Type.NUMBER,
      description: 'Monto total abonado en el ticket.',
    },
  },
  required: ['storeName', 'date', 'items', 'total'],
};

// Whitelist de tipos MIME aceptados para procesamiento de tickets
export const ALLOWED_RECEIPT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
] as const;

export type AllowedReceiptMimeType = (typeof ALLOWED_RECEIPT_MIME_TYPES)[number];

// Singleton de cliente GoogleGenAI
let cachedGenAIClient: GoogleGenAI | null = null;
let lastApiKey: string | null = null;

export function getGenAIClient(apiKey: string): GoogleGenAI {
  if (!cachedGenAIClient || lastApiKey !== apiKey) {
    cachedGenAIClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    lastApiKey = apiKey;
  }
  return cachedGenAIClient;
}

export async function parseReceiptWithGemini(imageBase64: string, mimeType: string) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_NOT_CONFIGURED');
  }

  // Validación estricta de tipo y contenido de imageBase64
  if (typeof imageBase64 !== 'string' || imageBase64.trim().length === 0) {
    throw new Error('INVALID_IMAGE_PAYLOAD');
  }

  // Whitelist para mimeType con fallback seguro a image/jpeg
  const validMime = ALLOWED_RECEIPT_MIME_TYPES.includes(mimeType as AllowedReceiptMimeType)
    ? mimeType
    : 'image/jpeg';

  const ai = getGenAIClient(apiKey);
  const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '').trim();
  if (cleanBase64.length < 20) {
    throw new Error('INVALID_IMAGE_PAYLOAD');
  }

  const response = await ai.models.generateContent({
    model: 'gemini-3.8-flash',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: validMime,
            data: cleanBase64,
          },
        },
        {
          text: RECEIPT_EXTRACTION_PROMPT,
        },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: RECEIPT_RESPONSE_SCHEMA,
      temperature: 0.1,
    },
  });

  const text = response.text;
  if (!text) {
    throw new Error('El modelo no devolvió datos del ticket.');
  }

  // Manejo seguro de JSON.parse con sanitización de delimitadores markdown
  try {
    const sanitizedText = text.trim().replace(/^```json\s*/i, '').replace(/```\s*$/i, '');
    return JSON.parse(sanitizedText);
  } catch {
    throw new Error('Error al interpretar la respuesta estructurada del modelo.');
  }
}

// Vercel Serverless Function Default Handler
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ success: false, error: 'Method Not Allowed' });
    return;
  }

  try {
    const { imageBase64, mimeType } = req.body || {};
    const cleanBase64 =
      typeof imageBase64 === 'string'
        ? imageBase64.replace(/^data:[^;]+;base64,/, '').trim()
        : '';
    if (!imageBase64 || typeof imageBase64 !== 'string' || cleanBase64.length < 20) {
      res.status(400).json({
        success: false,
        error: 'Falta la imagen del ticket o el formato base64 es inválido.',
      });
      return;
    }

    const cleanMime =
      typeof mimeType === 'string' &&
      ALLOWED_RECEIPT_MIME_TYPES.includes(mimeType as AllowedReceiptMimeType)
        ? mimeType
        : 'image/jpeg';

    const parsed = await parseReceiptWithGemini(imageBase64, cleanMime);
    res.status(200).json({ success: true, source: 'gemini', data: parsed });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message === 'GEMINI_API_KEY_NOT_CONFIGURED') {
      res.status(503).json({
        success: false,
        error: 'El servicio de análisis con IA no está configurado en el servidor.',
      });
      return;
    }
    if (message === 'INVALID_IMAGE_PAYLOAD') {
      res.status(400).json({
        success: false,
        error: 'El formato de imagen recibido no es válido.',
      });
      return;
    }
    res.status(500).json({
      success: false,
      error: message,
    });
  }
}
