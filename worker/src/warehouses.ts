import { z } from 'zod';
import type { Warehouse } from '../../shared/types';
import { HttpError, type Env } from './http';

export interface WarehouseConfig extends Warehouse {
  gid?: string;
  sheet?: string;
}

const Config = z
  .array(
    z
      .object({
        id: z.string().regex(/^[\w-]{1,20}$/, 'ids use letters, digits, - or _'),
        label: z.string().min(1).max(60),
        short: z.string().min(1).max(12),
        gid: z.string().regex(/^\d+$/).optional(),
        sheet: z.string().min(1).optional(),
      })
      .refine((w) => w.gid || w.sheet, 'each warehouse needs a gid or a sheet name'),
  )
  .min(1);

const DEFAULT: WarehouseConfig[] = [{ id: 'main', label: 'Main store', short: 'Main', sheet: 'Sheet1' }];

export function warehouses(env: Env): WarehouseConfig[] {
  if (!env.WAREHOUSES?.trim()) return DEFAULT;
  let raw: unknown;
  try {
    raw = JSON.parse(env.WAREHOUSES);
  } catch {
    throw new HttpError(500, 'bad_config', 'WAREHOUSES in wrangler.toml is not valid JSON.');
  }
  const parsed = Config.safeParse(raw);
  if (!parsed.success) throw new HttpError(500, 'bad_config', `WAREHOUSES in wrangler.toml: ${parsed.error.issues[0].message}`);
  return parsed.data;
}

/** The public part of the config, without sheet details. */
export const publicWarehouses = (env: Env): Warehouse[] => warehouses(env).map(({ id, label, short }) => ({ id, label, short }));
