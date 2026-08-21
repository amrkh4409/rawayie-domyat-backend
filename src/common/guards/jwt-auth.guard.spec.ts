import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  let reflector: { getAllAndOverride: jest.Mock };
  let guard: JwtAuthGuard;
  let superCanActivate: jest.SpyInstance;

  const handler = () => {};
  class TestController {}

  const context = {
    getHandler: jest.fn(() => handler),
    getClass: jest.fn(() => TestController),
  } as unknown as ExecutionContext;

  beforeEach(() => {
    jest.clearAllMocks();
    // AuthGuard('jwt') is memoized, so this is the same prototype JwtAuthGuard
    // extends — spying on it lets us prove whether the strategy was invoked.
    superCanActivate = jest
      .spyOn(AuthGuard('jwt').prototype, 'canActivate')
      .mockResolvedValue(true);
    reflector = { getAllAndOverride: jest.fn() };
    guard = new JwtAuthGuard(reflector as unknown as Reflector);
  });

  it('skips the passport strategy entirely for @Public() routes', () => {
    reflector.getAllAndOverride.mockReturnValue(true);

    expect(guard.canActivate(context)).toBe(true);
    expect(superCanActivate).not.toHaveBeenCalled();
  });

  it('delegates to the passport strategy for protected routes', async () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(superCanActivate).toHaveBeenCalledWith(context);
  });

  it('looks the @Public() flag up on both handler and class', async () => {
    reflector.getAllAndOverride.mockReturnValue(true);

    await guard.canActivate(context);

    expect(reflector.getAllAndOverride).toHaveBeenCalledWith('isPublic', [
      handler,
      TestController,
    ]);
  });
});
