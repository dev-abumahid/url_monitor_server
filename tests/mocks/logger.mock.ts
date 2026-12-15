import { vi } from 'vitest';

/**
 * Pino would print a JSON line for every handled 500, which buries the test
 * reporter output. The calls are still spies, so a test can assert on them.
 */
const createLoggerMock = () => {
  const logger = {
    trace: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
    silent: vi.fn(),
    level: 'silent',
    child: vi.fn(() => logger),
  };
  return logger;
};

const globalRef = globalThis as typeof globalThis & {
  __loggerMock?: ReturnType<typeof createLoggerMock>;
};
export const loggerMock = (globalRef.__loggerMock ??= createLoggerMock());
