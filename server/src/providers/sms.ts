import { config } from '../config.ts';
import { observeProviderCall, classifyUnknownFailure, type ProviderObserver } from '../services/technicalProviderObserver.ts';

export interface SmsProvider {
  name: string;
  /** true — код можно показать в ответе (только разработка) */
  exposesCode: boolean;
  send(phone: string, text: string): Promise<void>;
}

export class LogSms implements SmsProvider {
  name = 'log';
  exposesCode = true;
  sent: { phone: string; text: string }[] = [];
  async send(phone: string, text: string) {
    this.sent.push({ phone, text });
    console.log(`[sms] ${phone}: ${text}`);
  }
}

/** SMS.ru — https://sms.ru/api/send. Проверить формат ответа при подключении. */
/** An explicit refusal from SMS.ru (not an ambiguous network timeout). */
export class SmsRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SmsRejectedError';
  }
}

export class SmsRu implements SmsProvider {
  name = 'smsru';
  exposesCode = false;
  constructor(private apiId: string, private observer?: ProviderObserver) {}
  async send(phone: string, text: string) {
    if (!this.apiId) throw new Error('SMSRU_API_ID не задан');
    return observeProviderCall(this.observer, 'sms_send', () => this.sendOnce(phone, text),
      error => error instanceof SmsRejectedError ? 'rejected' : classifyUnknownFailure(error));
  }
  private async sendOnce(phone: string, text: string) {
    const to = phone.replace('+', '');
    const body = new URLSearchParams({ api_id: this.apiId, to, msg: text, json: '1' });
    const r = await fetch('https://sms.ru/sms/send', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' },
      body,
      signal: AbortSignal.timeout(15_000),
    });
    const j: any = await r.json().catch(() => null);
    // SMS.ru may return overall status=OK even if a particular recipient is rejected.
    const delivery = j?.sms?.[to];
    // SMS.ru /api/send documents exactly OK (100) and ERROR. A response
    // mentioning success and refusal at the same level is ambiguous, not
    // permission to discard a code or release its resend cooldown.
    const okCode = (value: unknown) => value === undefined || value === 100;
    const rejectedCode = (value: unknown) => value === undefined ||
      (typeof value === 'number' && Number.isInteger(value) && value >= 200);
    const recipientRejected = delivery?.status === 'ERROR' &&
      rejectedCode(delivery.status_code) && delivery.sms_id === undefined;
    const requestRejected = j?.status === 'ERROR' && rejectedCode(j.status_code) &&
      (j.sms === undefined || recipientRejected);
    const accepted = r.ok && j?.status === 'OK' && okCode(j.status_code) &&
      delivery?.status === 'OK' && okCode(delivery.status_code);
    if (!accepted) {
      // Only a consistent, explicit provider refusal permits immediate retry.
      // Missing/unknown status, contradictory data or non-2xx HTTP may follow
      // an accepted SMS; keep its cooldown and never retry automatically.
      const rejected = r.ok && (requestRejected ||
        (j?.status === 'OK' && okCode(j.status_code) && recipientRejected));
      if (rejected) {
        const reason = delivery?.status_text ?? j?.status_text ?? `HTTP ${r.status}`;
        throw new SmsRejectedError(`SMS.ru не принял сообщение: ${reason}`);
      }
      throw new Error('SMS.ru не подтвердил итог отправки; попробуйте позже');
    }
  }
}

export function createSms(observer?: ProviderObserver): SmsProvider {
  if (config.sms.provider === 'smsru') return new SmsRu(config.sms.smsruApiId, observer);
  return new LogSms();
}
