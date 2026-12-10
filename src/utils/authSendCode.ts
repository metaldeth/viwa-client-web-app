export type OtpChannel = 'FLASHCALL' | 'SMS';

export type CodeEntryPhase = 'ready' | 'pending' | 'failed';

/** How long send-code and check-code wait before the screen reports a dead request. */
export const AUTH_REQUEST_TIMEOUT_MS = 15_000;

export const AUTH_OFFLINE_MESSAGE = 'Нет интернета. Проверьте связь и повторите.';

export const AUTH_TRANSPORT_MESSAGE = 'Нет связи с сервером. Проверьте интернет и повторите.';

const TRANSPORT_ERROR_CODES = new Set(['ECONNABORTED', 'ERR_NETWORK', 'ETIMEDOUT', 'ERR_CANCELED']);

export type SendCodeApiError = {
  code?: string;
  message?: string;
  retryAfterSeconds?: number;
  status?: number;
};

export function parseOtpChannel(value: string | undefined): OtpChannel {
  return value === 'SMS' ? 'SMS' : 'FLASHCALL';
}

export function parseSendCodeApiError(error: unknown): SendCodeApiError {
  if (typeof error === 'object' && error !== null) {
    const err = error as SendCodeApiError;
    return {
      code: err.code,
      message: err.message,
      retryAfterSeconds:
        typeof err.retryAfterSeconds === 'number' ? err.retryAfterSeconds : undefined,
      status: err.status,
    };
  }

  if (error instanceof Error) {
    return { message: error.message };
  }

  return { message: 'Не удалось отправить код' };
}

export function isAuthTransportError(error: unknown): boolean {
  const parsed = parseSendCodeApiError(error);

  if (parsed.code && TRANSPORT_ERROR_CODES.has(parsed.code)) {
    return true;
  }

  if (parsed.status == null && (parsed.code == null || parsed.code === 'undefined')) {
    const message = parsed.message?.toLowerCase() ?? '';
    return message.includes('network') || message.includes('timeout');
  }

  return false;
}

export function getSendCodeErrorMessage(error: unknown): string {
  const parsed = parseSendCodeApiError(error);

  if (isAuthTransportError(error)) {
    return AUTH_TRANSPORT_MESSAGE;
  }

  if (parsed.code === 'DAILY_LIMIT') {
    return 'Превышен лимит: не более 5 запросов кода в сутки. Попробуйте завтра.';
  }

  if (parsed.code === 'RATE_LIMIT') {
    const seconds = parsed.retryAfterSeconds;
    if (seconds != null && seconds > 0) {
      return `Слишком частые запросы. Повторите через ${seconds} сек.`;
    }
    return 'Слишком частые запросы. Подождите немного и попробуйте снова.';
  }

  if (parsed.message && parsed.message !== 'Unauthorized') {
    return parsed.message;
  }

  return 'Не удалось отправить код';
}

export function buildSmsAuthPath(
  cooldownSeconds: number,
  phone: string,
  channel: OtpChannel,
  machineSerial?: string,
): string {
  const segment = `sms/${cooldownSeconds}/${phone}/${channel}`;
  return machineSerial
    ? `/m/${encodeURIComponent(machineSerial)}/auth/${segment}`
    : `/auth/${segment}`;
}

/** @deprecated Use {@link buildSmsAuthPath} with absolute paths */
export function buildSmsAuthRelativePath(
  cooldownSeconds: number,
  phone: string,
  channel: OtpChannel,
): string {
  return buildSmsAuthPath(cooldownSeconds, phone, channel);
}

export function getCodeEntryTitle(channel: OtpChannel, phase: CodeEntryPhase = 'ready'): string {
  if (phase === 'pending') {
    return 'Отправляем запрос';
  }

  if (phase === 'failed') {
    return 'Запрос не ушёл';
  }

  if (channel === 'SMS') {
    return 'Введите код из SMS';
  }

  return 'Ждём звонок';
}

export function getFlashcallFallbackHint(): string {
  return 'Не пришёл звонок?';
}

export function getResendReadyLabel(currentChannel: OtpChannel): string {
  if (currentChannel === 'FLASHCALL') {
    return 'Получить код по SMS';
  }

  return 'Запросить SMS повторно';
}

export function getResendWaitingLabel(seconds: number, currentChannel: OtpChannel): string {
  if (currentChannel === 'FLASHCALL') {
    return `SMS станет доступно через ${seconds} сек.`;
  }

  return `Запросить SMS повторно через ${seconds} сек.`;
}
