import { PrismaClient } from './generated/prisma/client';
async function t() {
  const p = new PrismaClient({ adapter: undefined as never } as any);
  const a = await p.refreshToken.findUnique({ where: { id: 'x' } });
  const b = await p.refreshToken.findFirst({ where: { id: 'x' } });
  const c = await p.refreshToken.findFirst({ where: { replacedByTokenId: 'x' } });
  const d = await p.refreshToken.findUnique({ where: { tokenHash: 'x' } });
  const x: string | null = a?.replacedByTokenId ?? null;
  const y: string | null = b?.replacedByTokenId ?? null;
  const z: string | null = c?.replacedByTokenId ?? null;
  const w: string | null = d?.replacedByTokenId ?? null;
  console.log(x, y, z, w);
}
