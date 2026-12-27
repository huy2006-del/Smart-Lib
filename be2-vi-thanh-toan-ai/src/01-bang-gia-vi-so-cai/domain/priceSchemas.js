import { z } from 'zod';

export const READER_GROUPS = Object.freeze(['STUDENT', 'LECTURER', 'STAFF']);
export const PAPER_SIZES = Object.freeze(['A4', 'A3']);

export const priceRuleItemSchema = z.object({
  readerGroup: z
    .string()
    .trim()
    .min(1, 'readerGroup là bắt buộc')
    .max(50)
    .transform((v) => v.toUpperCase())
    .refine((v) => READER_GROUPS.includes(v), {
      message: `readerGroup phải thuộc ${READER_GROUPS.join(', ')}`,
    }),
  paperSize: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => PAPER_SIZES.includes(v), {
      message: `paperSize phải thuộc ${PAPER_SIZES.join(', ')}`,
    }),
  color: z.boolean(),
  sides: z.coerce
    .number()
    .int()
    .refine((v) => v === 1 || v === 2, { message: 'sides chỉ nhận 1 hoặc 2' }),
  unitPrice: z.coerce.number().int().min(0, 'unitPrice không được âm').max(999_999_999),
});

export const createPriceTableSchema = z.object({
  version: z.string().trim().min(1, 'version là bắt buộc').max(100),
  name: z.string().trim().max(200).nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  validFrom: z.coerce.date({ invalid_type_error: 'validFrom không đúng định dạng ngày giờ' }),
  validTo: z.coerce.date({ invalid_type_error: 'validTo không đúng định dạng ngày giờ' }).nullable().optional(),
  rules: z.array(priceRuleItemSchema).max(100).optional(),
});

export const updatePriceTableSchema = z
  .object({
    version: z.string().trim().min(1).max(100).optional(),
    name: z.string().trim().max(200).nullable().optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    validFrom: z.coerce.date({ invalid_type_error: 'validFrom không đúng định dạng ngày giờ' }).optional(),
    validTo: z.coerce.date({ invalid_type_error: 'validTo không đúng định dạng ngày giờ' }).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Cần ít nhất một trường để cập nhật bảng giá',
  });

export const closePriceTableSchema = z.object({
  closeAt: z.coerce.date({ invalid_type_error: 'closeAt không đúng định dạng ngày giờ' }).optional(),
});

export const upsertPriceRulesSchema = z.object({
  rules: z.array(priceRuleItemSchema).min(1, 'Cần ít nhất 1 đơn giá').max(100),
});

export const listPriceTablesQuerySchema = z.object({
  active: z
    .preprocess((val) => {
      if (val === undefined || val === null || val === '') return undefined;
      if (typeof val === 'boolean') return val;
      if (val === 'true' || val === '1') return true;
      if (val === 'false' || val === '0') return false;
      return val;
    }, z.boolean().optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const priceTableIdParamSchema = z.object({
  id: z.string().uuid('Mã bảng giá (id) phải là UUID hợp lệ'),
});

export const quotePriceSchema = z.object({
  userId: z.string().uuid('userId phải là UUID hợp lệ'),
  userGroup: z
    .string()
    .trim()
    .min(1)
    .max(50)
    .transform((v) => v.toUpperCase())
    .default('STUDENT'),
  paperSize: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => PAPER_SIZES.includes(v), {
      message: `paperSize phải thuộc ${PAPER_SIZES.join(', ')}`,
    }),
  color: z.union([
    z.boolean(),
    z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => v === 'BW' || v === 'COLOR', { message: 'color phải là BW, COLOR hoặc boolean' }),
  ]),
  duplex: z.boolean(),
  freeSheets: z.coerce.number().int().min(0, 'freeSheets không được âm').default(0),
  paidSheets: z.coerce.number().int().min(0, 'paidSheets không được âm'),
  at: z.coerce.date().optional(),
});
