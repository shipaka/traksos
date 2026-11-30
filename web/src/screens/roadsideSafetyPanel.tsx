import { roadsideEmergency, roadsideSteps } from './roadsideSafety.ts';
export function RoadsideSafetyPanel() {
  return <section aria-label="Безопасность при поломке">
    <details>
      <summary>Поломка на трассе — что делать</summary>
      <p>Краткая справка для России. При угрозе жизни или ДТП с пострадавшими не ждите ответа TrakSOS.</p>
      <p><a href={roadsideEmergency.href}>Экстренные службы: {roadsideEmergency.number} ({roadsideEmergency.region})</a></p>
      <ol>{roadsideSteps.map(step => <li key={step.title}><strong>{step.title}</strong><p>{step.text}</p></li>)}</ol>
      <p>Справка не отправляет заявку, не определяет диагноз и не подтверждает прибытие помощи. Вне России используйте местный номер экстренных служб.</p>
    </details>
  </section>;
}
