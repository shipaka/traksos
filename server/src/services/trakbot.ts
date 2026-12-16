import type { Db } from '../db/index.ts';
import type { AuthUser } from '../http/router.ts';
import { bad, forbidden } from '../http/router.ts';
import { config } from '../config.ts';
import { maskPhones } from '../util.ts';
import { resolveGuideDestination } from './trakbotGuide.ts';
import { decideTrakBotAiLane, localSafetyTrakBotReply, safeTrakBotHints, safetyRelevantTrakBotPrompt, TRAKBOT_AI_LIMIT_24H } from '../domain/trakbotAiRouting.ts';
import { canUseGroundedAi, clarifyWithAiHints, groundedAiAnswer, neutralAiAnswer, dtcProvenance, neutralConversationEligible } from './trakbotAi.ts';
import { providerReady } from './trakbotProvider.ts';
import { offlineSmallTalk } from './trakbotOfflineTalk.ts';

export interface VehicleContext {
  make?: string;
  model?: string;
  year?: number;
  ecu?: string;
}

type Dtc = {
  code: string; title_en: string; title_ru: string | null;
  detail_ru: string | null; detail_en: string | null;
  source_url: string; review_state: string; protocol: string; make: string;
};
// Do not treat a vendor suffix as a verified generic OBD-II subtype.
const DTC_PATTERN = /(?<![\p{L}\p{N}])([PBCUРВС])[ \t]*([0-3][0-9A-F]{3})(?:([-:][0-9A-Z]{1,12}))?(?![\p{L}\p{N}])/giu;
const DTC_LIMIT = 5;
function parseDtcCodes(text: string) {
  const tokens = [...text.matchAll(DTC_PATTERN)].map(match => {
    const letter = match[1].toUpperCase();
    const code = ({ 'Р': 'P', 'В': 'B', 'С': 'C' } as Record<string, string>)[letter] ?? letter;
    return { original: match[0], code: code + match[2].toUpperCase(), suffix: match[3] ?? '' };
  });
  const all = [...new Set(tokens.map(token => token.code))];
  const codes = all.slice(0, DTC_LIMIT);
  const notes = [
    ...[...new Set(tokens.filter(t => t.original.toUpperCase() !== t.code && !t.suffix)
      .map(t => 'Распознано: ' + t.original + ' → ' + t.code + '.'))],
    ...[...new Set(tokens.filter(t => t.suffix)
      .map(t => 'Исходный код ' + t.original + ': выделена общая часть — ' + t.code + '; подтип ' + t.suffix + ' не расшифрован.'))],
    ...(all.length > DTC_LIMIT ? ['За один вопрос разбираю не больше пяти разных кодов. Не разобраны: ' + all.slice(DTC_LIMIT).join(', ') + '. Пришлите их отдельно.'] : []),
  ];
  return { codes, notes, incomplete: tokens.some(t => !!t.suffix) || all.length > DTC_LIMIT };
}
const SPN_PATTERN = /\bSPN\s*[:#-]?\s*\d{1,6}\b/i;
const NON_GENERIC_ECU = /\b(?:EBS|ABS|ECAS)\b/i;
function nonGenericDtcContext(question: string, vehicle: VehicleContext): boolean {
  return NON_GENERIC_ECU.test(question) || NON_GENERIC_ECU.test(vehicle.ecu ?? '');
}

export function extractDtcCodes(text: string): string[] {
  return parseDtcCodes(text).codes;
}

function vehicleLabel(v: VehicleContext): string {
  return [v.make?.trim(), v.model?.trim(), v.year, v.ecu?.trim()].filter(Boolean).join(' · ');
}

export type TrakBotRole = 'driver' | 'specialist';

/** Replies are deliberately conversational, not sales scripts. Grounding beats confidence. */
export function composeTrakBotReply(
  input: string, found: Dtc[], context: VehicleContext = {},
  previousUserMessages: string[] = [], role: TrakBotRole = 'driver',
): string {
  const parsed = parseDtcCodes(input);
  const { codes } = parsed;
  const vehicle = vehicleLabel(context);
  const expert = role === 'specialist';
  const danger = /\b(EBS|ABS|ECAS)\b|тормоз|рулев|педаль тормоза|brake|steer/i.test(input + ' ' + (context.ecu ?? ''));
  const safety = danger
    ? '\n\nВажно: если тормоза, рулевое или подвеска работают неправильно, не продолжайте движение до проверки специалистом.'
    : '';
  const incompatibleEcu = nonGenericDtcContext(input, context);
  const unsupportedProtocol = SPN_PATTERN.test(input) || /\bFMI\b/i.test(input);
  if (unsupportedProtocol) {
    return 'Понял, это формат грузовой диагностики. Напиши SPN и FMI полностью, марку, двигатель и блок. Расшифровка формата SPN/FMI (J1939) пока не поддерживается в этом чате; подтверждённой карточки именно этой ошибки не показано — наугад не дам. Если точной карточки нет, лучше подключить специалиста.' + safety;
  }
  if (codes.length) {
    if (incompatibleEcu) {
      return 'Смотри, тут надо уточнить формат. ' +
        (context.ecu?.trim() ? 'Указан блок ' + context.ecu.trim() + '.' : 'В вопросе упомянут блок EBS/ABS/ECAS.') +
        ' А код похож на универсальный OBD-II. Для этого блока значение может быть другим. Пришли код точно как на диагностике, включая систему и подтип — гадать не буду.' + safety;
    }
    const parts = codes.map((code) => {
      const row = found.find((x) => x.code === code);
      if (!row) return 'По ' + code + ' проверенной расшифровки пока нет. Лучше уточнить блок и формат кода.';
      const name = row.title_ru || row.title_en;
      const description = row.detail_ru ||
        (row.detail_en ? 'Есть английское описание в источнике, но русский технический перевод ещё не проверен.' : '');
      return code + ' — ' + name + '. ' + description + '\n' + dtcProvenance(row);
    });
    const followup = expert
      ? 'Для дальнейшего разбора нужны версия блока, условия появления, текущие параметры и проведённые измерения. Назови их — отделим факты от предположений.'
      : 'Что именно сейчас делает машина? Напиши симптом и когда ошибка появилась — попробуем сузить круг вопросов.';
    return [vehicle ? 'По машине: ' + vehicle + '.' : '', ...parsed.notes, ...parts,
      'Это общий OBD-II справочник, не подтверждённый диагноз конкретного блока. По одному коду менять детали нельзя.',
      followup].filter(Boolean).join('\n\n') + safety;
  }

  // Offline conversation is a tiny separate personality layer, never a
  // substitute for codes, platform navigation or safety-relevant diagnostics.
  const casualReply = offlineSmallTalk(input, previousUserMessages);
  if (casualReply) return casualReply;

  const prior = previousUserMessages.join(' ').toLowerCase();
  const first = input.toLowerCase();

  if (/^(спасибо|благодарю|спс|пасиб|супер|спасибо большое)[!.\s]*$/i.test(first)) {
    return 'Да не за что! Рад, если пригодилось. Если что-то ещё всплывёт — пиши.' + safety;
  }
  if (/как дела|как жизнь|что нового|как ты/i.test(first) && first.length < 90) {
    return 'Всё ровно, на связи. Я, конечно, ИИ, но поболтать и разобраться с вопросом могу. Как у тебя дела?' + safety;
  }
  if (/кто ты|ты человек|живой|что ты умеешь|что умеет бот|расскажи о себе/i.test(first)) {
    return 'Я TrakBot — автоматический помощник TrakSOS. Могу объяснить, где что находится на площадке, подсказать общие значения ошибок и задать правильные вопросы по машине. Серьёзную неисправность по переписке не подтвержу.' + safety;
  }
  if (/(?:сколько стоит|стоимость|цена).{0,55}(?:бот|трак[\s-]*бот|trak[\s-]*bot|помощ)|(?:бот|трак[\s-]*бот|trak[\s-]*bot).{0,55}(?:платн|бесплатн|стоит|цена|стоимость)/i.test(first)) {
    return 'Этот личный чат сейчас бесплатный. Дополнительные платные режимы отдельно не включены — без твоего отдельного согласия никаких списаний не будет.' + safety;
  }
  if (/поболта|поговорим|просто пообщ|как настроение/i.test(first)) {
    return 'Можно и просто поболтать. Что интересного сегодня случилось? Только не принимай меня за живого мастера — я всё-таки программа.' + safety;
  }
  if (/шутк|анекдот|пошути/i.test(first)) {
    return 'Небольшая гаражная классика: «Чего молчишь?» — «Не молчу, просто ошибок пока не записал». А вообще, что у тебя нового?' + safety;
  }
  if (/ты туп|не понимаешь|ерунд|бред/i.test(first) && first.length < 120) {
    return 'Может, я не так понял вопрос. Давай без догадок: что именно не совпало, код или симптом? Попробую разобраться точнее.' + safety;
  }

  const startupMentioned = /не завод|не запуска|не схватыв|стартер|запуск двигател|doesn.t start/i.test(first + ' ' + prior);
  if (startupMentioned && /щелк|щёлк|не крутит|молчит|не реагирует|тишина/i.test(first)) {
    return 'Ага, стартер двигатель не проворачивает. При включении зажигания приборы сильно гаснут или всё остаётся как обычно? Есть ли возможность проверить напряжение АКБ без разборки? Не перемыкай клеммы и не лезь под машину на обочине.' + safety;
  }
  if (startupMentioned && /крутит|вращает|вертит/i.test(first) && /не схватыв|не завод|без запуска|не запуска|крутит/i.test(first)) {
    return expert
      ? 'Окей, прокрутка есть, запуска нет. Какие коды записаны в ЭБУ двигателя и есть ли фактические параметры при прокрутке? Не будем приговаривать топливную аппаратуру без замеров.' + safety
      : 'Понял, стартер крутит, а мотор не запускается. Есть ошибки на панели или код из сканера? Напиши его и двигатель. С топливной системой высокого давления без мастера ничего не откручивай.' + safety;
  }
  if (/не завод|не запуска|не схватыв|стартер|запуск двигател|doesn.t start/i.test(first)) {
    return 'Давай разберёмся. Стартер крутит мотор, только щёлкает или вообще молчит? И что за машина — марка, год, двигатель? Начнём с простого, без опасных экспериментов.' + safety;
  }
  if (/аккумулятор|зарядк|генератор|напряжени/i.test(first)) {
    return 'Ясно. Двигатель работает или заглох? Что показывает панель и есть ли код ошибки? Если можешь безопасно измерить напряжение обычным вольтметром, напиши цифру. Генератор по одному симптому менять рано.' + safety;
  }
  if (/привет|здоров|салют|хай|добрый/i.test(first) && first.length < 40) {
    return 'Здорово! Что с машиной? Рассказывай, разберём по порядку.' + safety;
  }
  return fallbackTrakBotReply(expert) + safety;
}

function fallbackTrakBotReply(expert: boolean): string {
  return expert
    ? 'Слушаю. Пришли марку, год, двигатель, блок и точный код или опиши симптомы и измерения. Где есть подтверждённые данные — покажу; где их нет — так и скажу.'
    : 'Рассказывай, что случилось. Желательно марка, год, симптомы и код ошибки, если есть. По простому подскажу, а сложное без проверок выдумывать не стану.' + safety;
}

export class TrakBotService {
  constructor(private db: Db) {}

  async history(user: AuthUser, before?: string) {
    if(before!==undefined&&(!/^[1-9]\d{0,18}$/.test(before)||BigInt(before)>9223372036854775807n))
      throw bad('invalid_cursor','Некорректная страница переписки');
    // A private conversation. Never joins to broadcasts, order chats or support threads.
    await this.db.query("delete from trakbot_messages where user_id=$1 and created_at < now() - interval '90 days'", [user.id]);
    const rows = await this.db.query(
      `select m.id::text as id, m.role, m.body, m.action_path, m.action_label, m.ai_assisted, m.created_at
       from trakbot_messages m where m.user_id=$1 and ($2::bigint is null or m.id<$2::bigint)
       order by m.id desc limit 61`,
      [user.id,before??null],
    );
    const page=rows.slice(0,60);
    const nextBefore=rows.length>60?page.at(-1)?.id??null:null;
    return { messages: page.reverse(), nextBefore, freePilot: true };
  }

  async clearHistory(user: AuthUser) {
    // Serialize with the final commit of concurrent replies. A deleted thread
    // must not retain half of a user/bot pair after another request commits.
    await this.db.tx(async q => {
      await q.query('select pg_advisory_xact_lock(hashtext($1))', ['trakbot:' + user.id]);
      await q.query(`insert into trakbot_history_generation(user_id,generation) values($1,1)
        on conflict(user_id) do update set generation=trakbot_history_generation.generation+1`, [user.id]);
      await q.query('delete from trakbot_messages where user_id=$1', [user.id]);
    });
    return { cleared: true };
  }

  async reply(user: AuthUser, input: string, context: VehicleContext, allowAiProcessing = false) {
    const message = maskPhones(input).text.replace(/\b[A-HJ-NPR-Z0-9]{17}\b/gi, '[VIN скрыт]').trim();
    if (!message || message.length > 700) throw bad('invalid_message', 'Сообщение должно быть от 1 до 700 символов');
    // Reserve a quota slot before any expensive external call. The timestamp
    // ledger is deliberately independent of the user's deletable chat history.
    // Hold the per-account lock only for local SQL, never for provider I/O.
    const attempt = await this.db.tx(async q => {
      await q.query('select pg_advisory_xact_lock(hashtext($1))', ['trakbot:' + user.id]);
      await q.query("delete from trakbot_request_attempts where user_id=$1 and requested_at <= clock_timestamp() - interval '1 day'", [user.id]);
      const limit = await q.one<{ minute: number; day: number }>(
        "select count(*) filter (where requested_at > clock_timestamp() - interval '1 minute')::int as minute, count(*)::int as day from trakbot_request_attempts where user_id=$1",
        [user.id]);
      if ((limit?.minute ?? 0) >= 10 || (limit?.day ?? 0) >= 150)
        throw bad('trakbot_rate_limit', 'Слишком много сообщений. Попробуйте позже или обратитесь к специалисту.');
      await q.query('insert into trakbot_history_generation(user_id) values($1) on conflict(user_id) do nothing', [user.id]);
      const current = await q.one<{ generation: string }>(
        'select generation::text as generation from trakbot_history_generation where user_id=$1', [user.id]);
      if (!current) throw bad('trakbot_history_changed', 'История изменилась. Отправьте сообщение заново.');
      const entry = await q.one<{id:string}>('insert into trakbot_request_attempts(user_id) values($1) returning id::text as id', [user.id]);
      if (!entry) throw bad('trakbot_history_changed', 'Не удалось сохранить попытку. Отправьте сообщение заново.');
      return {id:entry.id,generation:current.generation};
    });
    const parsed = parseDtcCodes(message);
    const { codes } = parsed;
    const found = codes.length
      ? await this.db.query<Dtc>(
          "select code,protocol,make,title_en,title_ru,detail_ru,detail_en,source_url,review_state from diagnostic_codes where protocol='OBD2' and make='GENERIC' and ecu='' and code=any($1::text[])",
          [codes],
        )
      : [];
    const prior = await this.db.query<{ role: string; body: string }>(
      "select role, body from trakbot_messages where user_id=$1 and role='user' order by id desc limit 8",
      [user.id],
    );
    const specialist = user.roles.some((r) => ['master','service','admin','moderator'].includes(r));
    const isNavigationSafe = codes.length === 0 && !SPN_PATTERN.test(message) && !/\bFMI\b/i.test(message);
    const critical = safetyRelevantTrakBotPrompt(message, context.ecu);
    let guide = isNavigationSafe && !critical ? resolveGuideDestination(message, user.roles) : null;
    if (guide?.destination.path === '/tech/codes' &&
        !user.roles.some((r) => ['admin','moderator'].includes(r))) {
      const p = await this.db.one<{ verification: string }>(
        'select verification from performer_profiles where user_id=$1', [user.id]);
      if (p?.verification !== 'approved') {
        const hasFieldCabinet = user.roles.some(r => r === 'master' || r === 'tow');
        guide = hasFieldCabinet
          ? { text: 'Техническая база откроется после подтверждения твоего профиля специалиста.',
              destination: { path: '/work/docs', label: 'Проверка документов' } }
          : { text: 'Для технической базы требуется подтверждённый профиль специалиста. Кабинет выездного мастера недоступен для текущей роли СТО. Уточнить условия доступа можно в поддержке.',
              destination: { path: '/support', label: 'Уточнить доступ к технической базе' } };
      }
    }
    const previousQuestions = prior.map((r) => r.body);
    const offlineReply = !guide && codes.length === 0
      ? offlineSmallTalk(message, previousQuestions) : null;
    const deterministic = guide?.text ?? (critical && codes.length===0 ? localSafetyTrakBotReply() :
      composeTrakBotReply(message, found, context, previousQuestions, specialist ? 'specialist' : 'driver'));
    const unsupported = SPN_PATTERN.test(message) || /\bFMI\b/i.test(message);
    const mismatch = nonGenericDtcContext(message, context);
    const modelSettings = {
      enabled: config.trakbot.llmEnabled && allowAiProcessing,
      apiKey: config.trakbot.llmApiKey,
      model: config.trakbot.llmModel,
      transport: config.trakbot.llmTransport === 'local' ? 'local' as const : 'api' as const,
      localUrl: config.trakbot.llmLocalUrl,
    };
    const lane = decideTrakBotAiLane(message,{
      enabled:providerReady(modelSettings), consent:allowAiProcessing, hasLocalGuide:!!guide,
      hasLocalReply:!!offlineReply || deterministic!==fallbackTrakBotReply(specialist),
      hasDtc:codes.length>0, exactGroundedDtc:parsed.notes.length===0 &&
        canUseGroundedAi(allowAiProcessing, found, codes, context),
      unsupportedDtc:unsupported || mismatch || critical, neutral:neutralConversationEligible(message),
    });
    let generated:string|null=null;
    if(lane!=='local'){
      const reserved=await this.db.tx(async q=>{
        await q.query('select pg_advisory_xact_lock(hashtext($1))',['trakbot:'+user.id]);
        const reservation=await q.one<{id:string}>(`
          update trakbot_request_attempts a set ai_used=true
          where a.id=$1::bigint and a.user_id=$2 and not a.ai_used
            and a.requested_at > clock_timestamp() - interval '1 day'
            and exists (select 1 from trakbot_history_generation g where g.user_id=$2 and g.generation=$3::bigint)
            and (select count(*) from trakbot_request_attempts b where b.user_id=$2 and b.ai_used
                 and b.requested_at > clock_timestamp() - interval '1 day') < $4
          returning a.id::text as id`,[attempt.id,user.id,attempt.generation,TRAKBOT_AI_LIMIT_24H]);
        return !!reservation;
      });
      if(reserved){
        if(lane==='grounded') generated=await groundedAiAnswer('',[],{},found,modelSettings);
        else if(lane==='neutral') generated=await neutralAiAnswer('Давай поболтаем',[],modelSettings);
        else generated=await clarifyWithAiHints(safeTrakBotHints(message),modelSettings);
      }
    }
    // Verified field experience is only attached for validated technicians and
    // a matching vehicle. Never use it as a universal repair instruction.
    let caseNotes = '';
    // No "similar successful repair" without complete model, ECU and model year:
    // matching one DTC across vehicle generations is not evidence of identical cause.
    if (specialist && codes.length && !parsed.incomplete && !nonGenericDtcContext(message, context) &&
        !SPN_PATTERN.test(message) && !/\bFMI\b/i.test(message) &&
        context.make?.trim() && context.model?.trim() && context.ecu?.trim() &&
        context.year && Number.isInteger(context.year)) {
      const staff = user.roles.some((r) => ['admin','moderator'].includes(r));
      const profile = staff ? { verification: 'approved' } :
        await this.db.one<{ verification: string }>(
          'select verification from performer_profiles where user_id=$1', [user.id],
        );
      if (profile?.verification === 'approved') {
        const matches = await this.db.query<{
          make: string; model: string; ecu: string; code: string;
          symptoms: string; checks_performed: string; verified_fix: string;
        }>(
          "select make,model,ecu,code,symptoms,checks_performed,verified_fix from technical_repair_cases where review_state='approved' and code=any($1::text[]) and lower(make)=lower($2) and lower(model)=lower($3) and lower(ecu)=lower($4) and production_year=$5::int order by id desc limit 2",
          [codes, context.make.trim(), (context.model ?? '').trim(), (context.ecu ?? '').trim(), context.year ?? null],
        );
        if (matches.length) {
          caseNotes = '\n\nИз проверенных кейсов коллег для похожей комплектации (не заводская инструкция):\n' +
            matches.map((x) => {
              // Approved legacy field cases may still contain names, VINs or
              // telephone numbers. Publishing the case never authorizes sharing
              // the former participant's contacts in another account's chat.
              const safe = (value: string) => maskPhones(String(value ?? '')).text
                .replace(/\b[A-HJ-NPR-Z0-9]{17}\b/gi, '[VIN скрыт]').slice(0, 500);
              return safe(x.code) + ' · признаки: ' + safe(x.symptoms) +
                '; проверяли: ' + safe(x.checks_performed) +
                '; в том случае помогло: ' + safe(x.verified_fix);
            }).join('\n') +
            '\nСравни конфигурацию и измерения до любых ремонтных действий.';
        }
      }
    }
    const answer = (lane==='grounded' && generated ? deterministic + '\n\n' + generated : generated ?? deterministic) + caseNotes;
    const coverage = unsupported ? 'not_supported' : (mismatch && codes.length) ? 'mismatched_protocol'
      : codes.length ? (!parsed.incomplete && codes.every((code) => found.some((row) => row.code === code)) ? 'generic_found' : 'partial_or_missing')
      : 'initial_triage';
    const handoffSuggested = coverage === 'partial_or_missing' || coverage === 'not_supported' || coverage === 'mismatched_protocol';
    // Persist the authored action alongside the answer, not as transient UI state.
    // Only customers may open the consultation form; a hybrid specialist keeps the existing specialist behavior.
    const consultation = handoffSuggested && !specialist && user.roles.some(r => r === 'client' || r === 'driver');
    const destination = guide?.destination ?? (consultation ? { path: '/new/consult', label: 'Связаться с мастером' } : null);
    // Billing is deliberately disabled. No authorization or capture is made for an unverified answer.
    return this.db.tx(async (q) => {
      // Clearing the thread while this response was being computed must
      // prevent both messages from reappearing, even after a slow provider.
      await q.query('select pg_advisory_xact_lock(hashtext($1))', ['trakbot:' + user.id]);
      const current = await q.one<{ generation: string }>(
        'select generation::text as generation from trakbot_history_generation where user_id=$1', [user.id]);
      if (current?.generation !== attempt.generation)
        throw bad('trakbot_history_changed', 'История изменилась. Отправьте сообщение заново.');
      const [userMessage] = await q.query<{ id: string; role: 'user'; body: string; created_at: string }>(
        "insert into trakbot_messages(user_id,role,body) values($1,'user',$2) returning id::text as id,role,body,created_at",
        [user.id, message],
      );
      const [bot] = await q.query<{ id: string; role: string; body: string; action_path: string | null; action_label: string | null; ai_assisted: boolean; created_at: string }>(
        "insert into trakbot_messages(user_id,role,body,action_path,action_label,ai_assisted) values($1,'bot',$2,$3,$4,$5) returning id::text as id,role,body,action_path,action_label,ai_assisted,created_at",
        [user.id, answer, destination?.path ?? null, destination?.label ?? null, generated!==null],
      );
      return { userMessage, message: bot, freePilot: true, aiUsed: !!generated, coverage, chargeAllowed: false, handoffSuggested };
    });
  }

  async expertLookup(user: AuthUser, query: string) {
    const staff = user.roles.some((r) => ['admin','moderator'].includes(r));
    if (!staff) {
      if (!user.roles.some((r) => ['master','service'].includes(r))) throw forbidden();
      const profile = await this.db.one<{verification:string}>('select verification from performer_profiles where user_id=$1', [user.id]);
      if (profile?.verification !== 'approved') throw forbidden('Технический справочник доступен после проверки специалиста');
    }
    const q = query.trim().slice(0, 60);
    if (q.length < 2 || !/[\p{L}\p{N}]/u.test(q)) return { items: [] };
    // Literal substring matching, not caller-supplied SQL LIKE wildcards:
    // % / _ from a technician's query cannot enumerate an unrelated catalogue.
    const items = await this.db.query(
      `select protocol,make,ecu,code,title_en,title_ru,detail_en,detail_ru,
              causes,symptoms,source_url,source_license,review_state,updated_at
         from diagnostic_codes d
        where (left(upper(code),length($1))=upper($1)
           or position(lower($2) in lower(title_en))>0
           or position(lower($2) in lower(coalesce(title_ru,'')))>0)
          and not exists (select 1 from diagnostic_code_review_log l
            where l.canonical_protocol=d.protocol and l.canonical_make=d.make
              and l.canonical_ecu=d.ecu and l.canonical_code=d.code)
        order by case when code = upper($3) then 0 else 1 end, code limit 30`,
      [q, q, q],
    );
    return { items };
  }
}
