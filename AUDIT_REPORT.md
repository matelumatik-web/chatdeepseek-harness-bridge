# ChatDeepSeek → DeepSeek Harness bridge

## Технический отчёт об устройстве и границах доверия

**Назначение.** Исходная документация для независимого аудита: что именно запущено, какие данные и куда передаются, какие свойства кода являются гарантиями, а какие — предположениями, и что следует проверять в первую очередь.

**Статус документа.** Это описание системы, подготовленное по исходникам и наблюдаемому состоянию стенда, а не заключение независимого аудитора. Динамические проверки ниже были только читающими (GET/OPTIONS); `handoff` и `activate` в этом проходе не вызывались.

> **Публичная редакция — 2026-12-18.** Перед публикацией живые значения `sessionId`
> и `allowedOrigins` заменены плейсхолдерами во всей git-истории, а домашний путь
> пользователя — на `~`. README переписан для публичного репозитория; добавлены
> LICENSE, SECURITY.md и docs/screenshot.png. Исторические SHA-256-срезы ниже
> относятся к состояниям стенда до этой редакции и не являются контрольными
> суммами текущего дерева. Это описание стенда, а не независимое заключение.

> **Публичная сборка dist3 — 2026-12-18.** Chrome-расширение обновлено до 1.9.1:
> в строке готовности панели больше не выводятся название и ID целевой сессии.
> Исходники и скриншот обновлены; остальной текст отчёта — исторический срез.

> **Окончательный релиз v1.5.0 — 2026-12-18.** Актуальные версии: плагин 1.5.0,
> расширение 1.9.2. Мост передаёт текст в текущую открытую сессию основного окна
> DSH; ключ `sessionId` в конфигурации игнорируется. Ниже — исторические срезы
> аудита и упаковки 1.4.0 / 1.9.1; теги тех выпусков удалены. Актуальные сведения
> — в [README](README.md) и релизе v1.5.0.

> **Исторический срез.** Основной текст ниже описывает состояние до доработки 2026-12-16 (плагин 1.2.0 / расширение 1.7.0) и сохранён как история аудита. Актуальный итог после P1–P3, R-05, R-09, live handoff и заморозки macOS — в разделе [«После P1–P3»](#после-p1p3) ниже; текущие версии — 1.4.0 / 1.9.1. Готовый дистрибутив и очистка — в разделе [«Упаковка и очистка»](#упаковка-и-очистка).

| Параметр среза | Значение |
| --- | --- |
| Время среза | 2026-12-16 22:58 MSK |
| Корень исходников | `~/Documents/ChatDeepSeek-Harness-bridge` |
| Host-плагин | `@local/dsh-chatdeepseek-bridge` 1.2.0 |
| Chrome-расширение | «ChatDeepSeek → DeepSeek Harness» 1.7.0, ID `<EXTENSION_ID>`, Manifest V3 |
| DeepSeek Harness | 0.3.0-rc.3 |
| Chrome | 159.0.8154.59 |
| ОС стенда | macOS 27.3 |
| Запущенный endpoint | `127.0.0.1:52723`, слушает процесс `DeepSeek` (PID в срезе — 8149) |
| Контроль версий | `.git` отсутствует; `scripts/` пуст; автоматических тестов в каталоге нет |

> **Секреты.** Действующее значение общего токена в этом отчёте намеренно не приводится. В исходниках он находится в `chrome-extension/config.js:3` и `dsh-chatdeepseek-bridge/cordis.patch.yml:5`; оба файла имеют права `0600`, но сам токен хранится открытым текстом.

---

## После P1–P3

**Заморозка macOS — 2026-12-18 08:47 MSK.** Основной текст ниже сохранён как
исторический аудит среза 1.2.0 / 1.7.0. Ниже — фактическое итоговое состояние.

| Параметр | Значение |
| --- | --- |
| DSH host-плагин | `@local/dsh-chatdeepseek-bridge` **1.4.0** |
| Chrome-расширение | «ChatDeepSeek → DeepSeek Harness» **1.9.1**, Manifest V3 |
| ID расширения | `<EXTENSION_ID>` (закреплён `manifest.key`) |
| Тесты | `./scripts/test.sh` → **27/27**, fail 0 |
| Рабочая цель моста | `<REPLACE_WITH_EXISTING_SESSION_ID>` (возвращена) |
| Baseline | тег `v1.4.0-macos-final`; worktree чистый; полный commit SHA — в git |

**Что изменилось после исходного аудита**

- **P1–P3:** токен ротирован (64 hex) и убран из `config.js`; exact-Origin
  allowlist, проверка `Host`, закрытый Shadow Root, `isTrusted`/`composedPath`,
  10-минутная идемпотентность `clientRequestId`, честный `503`/`ready:false`,
  `listenError`, валидация конфига и loopback-only endpoint. Тесты и README
  синхронизированы с кодом.
- **R-05:** добавлены `scripts/html-fixtures/` и тесты по ним для
  `collectLastTexts` (последний запрос и ответ), `buildTranscript` (роли,
  форматирование), `collectWholeConversation` (две подгружаемые страницы,
  хронология, возврат прокрутки, 15 проходов) и выделения. В README описан
  раздел «Ограничения чтения»: CSS-эвристики, лимит 15 проходов, неполнота
  «всего диалога» при смене вёрстки и отсутствие автопроверки полноты.
- **R-09:** на каждый дошедший до `/handoff` запрос `index.js` пишет один
  структурированный `ctx.logger.info` с `ts` (ISO-8601 UTC), `clientRequestId`
  (UUID или `null`), `sessionId`, `result` и `reason`. `result` —
  `accepted` | `duplicate` | `rejected`; для успеха `reason: queued`, для повтора
  `already-accepted`, для отказа — код ошибки. Текст и токен не попадают в запись.
- **Стабильный ID:** добавлен `manifest.key` (base64 DER SPKI публичного RSA-ключа);
  Chrome после перезагрузки дал новый ID и отключил старую path-derived запись.
  Старая запись `<EXTENSION_ID>` удалена, `allowedOrigins` в
  `cordis.patch.yml` и `cordis.patch.example.yml` обновлён на новый ID; старый
  Origin → 403, новый → 200 с точным `Access-Control-Allow-Origin`. Для нового ID
  заново сохранён общий токен в `chrome.storage.local`; страница настроек
  подтвердила связь с плагином 1.4.0, панель на chat.deepseek.com — готова.
- **Live handoff 2026-12-18:** в отдельной сессии «Проверка моста ChatDeepSeek →
  Harness» (`<REPLACE_WITH_EXISTING_SESSION_ID>`) после временного
  переключения `sessionId` и перезагрузки плагина 1.4.0 `POST /handoff` с
  `clientRequestId=e0b13110-a19f-4a01-89c6-47302f211219` вернул 200. Durable-очередь
  `inbox.queues['next-turn']` содержала ровно один элемент с этим `rpcId`; повтор того
  же тела с тем же ID вернул тот же 200 и не изменил очередь; `status` показал
  `delivery.state:"accepted"`. После `sleep 120` элемент был снят и выполнен один раз:
  в логе сессии ровно один `agent/inbox/spliced` и один `user/message` с этим
  `rpcId`, ответ `bridge-live-final-queue-ok`. `sessionId` возвращён на рабочую
  сессию, `/status` → 200, `ready:true`, плагин 1.4.0.

### Статусы R-пунктов на 2026-12-18

| ID | Статус | Основание / граница |
| --- | --- | --- |
| R-01 | Закрыт с принятым остаточным риском | Токена в `config.js` нет; 64 hex; владение профилем/бэкапом по-прежнему даёт доступ (локальная модель). |
| R-02 | Закрыт | Exact Origin allowlist, `Host`, preflight только на известные маршруты, нет `*`. |
| R-03 | Закрыт | Закрытый Shadow Root, `isTrusted`, `composedPath`; защита не абсолютна против других расширений. |
| R-04 | Закрыт с ограничением | Последовательная и параллельная дедупликация; карта in-memory, TTL 10 минут, после перезапуска теряется. |
| R-05 | Частично; остаточный риск принят | Фикстуры, тесты и документированные ограничения; чтение остаётся CSS-эвристиками, после смены вёрстки возможна неполнота, лимит 15 проходов. |
| R-06 | Закрыт | README синхронизированы с кодом, фактическим title сессии и режимами чтения. |
| R-07 | Закрыт | Валидация конфига, `listening`-состояние, `listenError` и HTTP 503 покрыты тестами. |
| R-08 | Закрыт | Git, 27 тестов, новые фикстуры, SHA-256-срез, commit/tag. |
| R-09 | Закрыт по согласованному объёму | Структурный `info`-журнал без текста/токена; штатный лог DSH, не отдельное tamper-evident хранилище; source URL/IP не входят. |
| R-10 | Закрыт | Настройки принимают только явный loopback HTTP-origin с портом. |
| R-11 | Закрыт | При сбое `list`/сессии `status` возвращает HTTP 503 и `ready:false`. |

**Остаточные follow-up.** Наблюдать за вёрсткой DeepSeek и обновлять фикстуры/селекторы
при её изменении (R-05); при необходимости внешнего аудита — отдельное durable
tamper-evident хранилище и более длинная история дедупликации. Windows/Linux-ветка и
подпись/нотаризация P4 в эту macOS-заморозку не входят.

### SHA-256-срез на 2026-12-18

Все файлы из текущего git-дерева, кроме самого `AUDIT_REPORT.md` (самоописание).
Снимок снят после правок документации и до финального commit; проверьте
`git rev-parse v1.4.0-macos-final^{commit}`.

Это срез до упаковки. Актуальный срез после упаковки и очистки — в разделе
[«Упаковка и очистка»](#упаковка-и-очистка) ниже.

```text
b0847c87cadf84cfc69e87e0ed2a3ecdc7b723d69625433a91a93c56b384412a  .gitignore
80f633408af494404fee5aa367346e707ffab54fa1983666cc98f2d81fcfe146  README.md
095e6df9ef7693e6f6fdbbc2e0457251a54f04295957e21969d4212c1b1eaaae  chrome-extension/background.js
94334775633d67c47461d3ec3fe8ee9b9d746ad408e7dc052532857d30bf0ea5  chrome-extension/config.js
7fecc43bb00859704f039d8ea696aaa5d9f01e4942095ac8c1898931a2ef4517  chrome-extension/content.js
7894a20e9b8fd9b4cf4d7c0b19cd3fa00c2e59d86ef6d4304b2b559243ef499b  chrome-extension/manifest.json
77e6bc2b39d3338b8c313f26d3e120f82b9abee8fd3a8e52901a1b2e34e6b98e  chrome-extension/options.html
f0ebccf06e7d3af20a4b4111bb09fb9715149d0aed7d2f92b6e84efd938d2b8f  chrome-extension/options.js
b22fb9c175fada843912c9b1655a645b96d3f083c668b36177fb5f3689f0c0ea  chrome-extension/settings.js
ed3f5cbf36255a30e95e6fa5a02efd92b27f85c5910872bfc2e438067412b6ff  dsh-chatdeepseek-bridge/README.md
0aaddc104596af4712b0a2d419ab234066ccf31242501c4f5b8ff110e04cdded  dsh-chatdeepseek-bridge/cordis.patch.example.yml
2bdd3606954213c1433daf03e36c47620aa72bb03a1c17852bad1ad67d841a7f  dsh-chatdeepseek-bridge/icon.svg
3c922b9fc9bc6ae5ef84309627ad75a7cabe1cb967027b49bb75673111cd446b  dsh-chatdeepseek-bridge/index.js
350b74b83af6b4c0302f0c6a7c952786fb260b89ab9150239aaf5c47b8191fce  dsh-chatdeepseek-bridge/locale/en.json
42225abc85b326419cdff3ab278dc95e09553aff33637577f0b8f5ad72b1d172  dsh-chatdeepseek-bridge/locale/ru.json
cee4a48c588a1eef1c79d260bbe4829da1f9ad9d9647e2acb954670b5fb89fe9  dsh-chatdeepseek-bridge/package.json
2468a7cba0b4e20924796882eeb936403459a381b30ce4737a83a530a28be06f  package.json
9b29798af9768a282bbf2719e52379dd76528dffffb205772c21cd099ee15326  pnpm-lock.yaml
d28efb45716cc1d12abe71018637e9c0af085055e305f37a027ec2c5a991fc46  scripts/html-fixtures/last-answer.html
cd1e98c89d2459159df728cd904a4a8652dad451e05d92060744e2159f09a3ce  scripts/html-fixtures/last-request.html
e51a0012a42a7504e00b4340b506e20579e3f1439a447847966e47f7c224b31b  scripts/html-fixtures/selection.html
28e8ebb38d0a071389fccda83a2947bde36413f987b5f69b427394bc8339128f  scripts/html-fixtures/whole-dialog.html
540c7f7ada6409a4bd039db9ea8dc59b1dba68dda9e42715e8d9f3b0218ae81a  scripts/test.sh
67a342f3e0636c8bdd629428c526625c99de6d53bc647735d0c1d3be38effeec  tests/bridge.test.mjs
d19016a85a110234eac975b7adc7ebb0dd4ced1ba5f723fa6ece3c19f7af4870  tests/content.test.mjs
1d89de27517e3df97d02ff2dad65e787f5730a90f3d34baf379cdb75bd024f6f  tests/settings.test.mjs
```

---

## Упаковка и очистка

**Вариант A — 2026-12-18, после заморозки `v1.4.0-macos-final`.** Собран автономный
дистрибутив; живые секреты в него не входят. Очистка выполнена после проверки
зависимостей и без изменения исходников, тестов или истории git.

| Параметр | Значение |
| --- | --- |
| Каталог сборки | `dist/` — 17 файлов |
| ZIP | `ChatDeepSeek-Harness-bridge-v1.4.0.zip` — 32 776 байт |
| SHA-256 ZIP | `4bac1feeaacb660117e13b3685ca7e493cfcda6c8f32a7359e2c29abc9f8feaa` |
| Sidecar | `ChatDeepSeek-Harness-bridge-v1.4.0.zip.sha256`; `shasum -a 256 -c` → OK |
| Тесты | после восстановления `jsdom` из lockfile: `./scripts/test.sh` → **27/27**, fail 0 |
| Baseline | тег `v1.4.0-macos-final-dist`; worktree чистый; commit — в git |

**Что создано.** `dist/` содержит `install.sh`, `uninstall.sh`,
`README-INSTALL.md`, `chrome-extension/` (7 файлов) и
`dsh-chatdeepseek-bridge/` (7 файлов: `index.js`, `package.json`, `icon.svg`,
`README.md`, два locale-файла и безопасный `cordis.patch.example.yml`).
`install.sh` проверяет `node`/`dsh`, копирует плагин в
`~/dsh-chatdeepseek-bridge`, при первом запуске создаёт там `cordis.patch.yml`
из шаблона и останавливается с кодом 2 до заполнения плейсхолдеров. После
заполнения он регистрирует плагин командой
`dsh plugin --profile "${DSH_PROFILE:-desktop}" add "$STAGE"`; при её ошибке
создаёт symlink
`~/.dsh/profiles/<профиль>/node_modules/@local/dsh-chatdeepseek-bridge` и
предупреждает, что это аварийный путь. В конце открывает
`chrome://extensions/`. `uninstall.sh` пытается выполнить
`dsh plugin ... remove`, снимает symlink, ведущий в staging, и удаляет
`~/dsh-chatdeepseek-bridge`; расширение Chrome удаляется вручную.

**Секреты.** В `dist/` и ZIP отсутствуют действующие `token`, `sessionId` и
`allowedOrigins`: проверка по всем файлам и записям ZIP дала 0 совпадений.
Живой `cordis.patch.yml` не копировался; в шаблоне только плейсхолдеры
`REPLACE_WITH_...`, а `.gitignore`-секреты остались вне архива. Публичный
`manifest.key` входит в расширение намеренно — он нужен для стабильного ID.

**Проверки.** `bash -n dist/install.sh` и `bash -n dist/uninstall.sh` — OK. ZIP
распакован во временный каталог: 17 файлов, `diff -rq` с `dist/` совпал, права
`+x` на обоих скриптах сохранились. `install.sh` и `uninstall.sh` прогнаны в
изолированном `HOME` с stub-`dsh`: первый запуск останавливается до регистрации,
второй вызывает `dsh plugin add`, fallback создаёт symlink, `uninstall.sh`
снимает его и staging; `chrome://extensions` в этом smoke-тесте не открывался
(`DSH_BRIDGE_NO_OPEN=1`). Живой профиль DSH и Chrome не изменялись.

**Удалено:**

- `node_modules/` — 1538 неотслеживаемых gitignored-файлов, 23 МиБ. Нужен только
  тестам (`jsdom`), в `dist/` не входит. Для контрольного прогона временно
  восстановлен командой `pnpm install --frozen-lockfile --offline`, после
  `./scripts/test.sh` снова удалён; в файловом срезе его нет.
- `dsh-chatdeepseek-bridge/scripts/` — пустой каталог; удалён через `rmdir`.
- Временные каталоги распаковки и smoke-проверки в `/tmp` — удалены по завершении.

**Не найдено в рабочем дереве** (поэтому не удалялось): `.DS_Store`, старые
ZIP/`.sha256`, `*.log`, `*.bak`, дубликаты README, устаревшие скрипты и лишние
пустые каталоги. `dsh-chatdeepseek-bridge/README.md` — отдельная документация
пакета, не дубль корневого README; сохранён. `scripts/test.sh` с фикстурами,
`AUDIT_REPORT.md`, `README.md`, исходники, git-история и теги не изменялись
очисткой. Актуальная iCloud-копия перезаписана финальным срезом (без `.git` и
`node_modules`, с новым ZIP и `.sha256`).

**Что осталось проверить.** Реальный запуск `dist/install.sh` против рабочего
профиля DSH с настоящими `dsh`/`pnpm` и загрузка unpacked Chrome здесь не
выполнялись (проверен только изолированный stub и синтаксис). Fallback-symlink
не регистрирует пакет в профиле автоматически — после его срабатывания нужно
устранить ошибку CLI и повторить установку. R-05 остаётся CSS-эвристикой с
лимитом 15 проходов; отдельное tamper-evident хранилище аудита, Windows/Linux
и подпись/нотаризация P4 — вне этой заморозки.

### SHA-256-срез после упаковки и очистки (2026-12-18)

**Исторический срез:** все 45 файлов из git-дерева этого среза, кроме самого
`AUDIT_REPORT.md` (самоописание), включая `dist/`, ZIP и sidecar. Снимок снят до
финального commit `v1.4.0-macos-final-dist`; ZIP и sidecar ниже уже вынесены из
Git — актуальный срез в конце раздела.

```text
b0847c87cadf84cfc69e87e0ed2a3ecdc7b723d69625433a91a93c56b384412a  .gitignore
4bac1feeaacb660117e13b3685ca7e493cfcda6c8f32a7359e2c29abc9f8feaa  ChatDeepSeek-Harness-bridge-v1.4.0.zip
97a4b0e346bfb2ce6f6c84ab11270c98ab6c8f176b165ece2a1de6bc9932b9e1  ChatDeepSeek-Harness-bridge-v1.4.0.zip.sha256
80f633408af494404fee5aa367346e707ffab54fa1983666cc98f2d81fcfe146  README.md
095e6df9ef7693e6f6fdbbc2e0457251a54f04295957e21969d4212c1b1eaaae  chrome-extension/background.js
94334775633d67c47461d3ec3fe8ee9b9d746ad408e7dc052532857d30bf0ea5  chrome-extension/config.js
7fecc43bb00859704f039d8ea696aaa5d9f01e4942095ac8c1898931a2ef4517  chrome-extension/content.js
7894a20e9b8fd9b4cf4d7c0b19cd3fa00c2e59d86ef6d4304b2b559243ef499b  chrome-extension/manifest.json
77e6bc2b39d3338b8c313f26d3e120f82b9abee8fd3a8e52901a1b2e34e6b98e  chrome-extension/options.html
f0ebccf06e7d3af20a4b4111bb09fb9715149d0aed7d2f92b6e84efd938d2b8f  chrome-extension/options.js
b22fb9c175fada843912c9b1655a645b96d3f083c668b36177fb5f3689f0c0ea  chrome-extension/settings.js
9c627c7f791fbe55b1a0400c6c6f9f1b3d42cac8047bc4f77d0754de5d41ff07  dist/README-INSTALL.md
095e6df9ef7693e6f6fdbbc2e0457251a54f04295957e21969d4212c1b1eaaae  dist/chrome-extension/background.js
94334775633d67c47461d3ec3fe8ee9b9d746ad408e7dc052532857d30bf0ea5  dist/chrome-extension/config.js
7fecc43bb00859704f039d8ea696aaa5d9f01e4942095ac8c1898931a2ef4517  dist/chrome-extension/content.js
7894a20e9b8fd9b4cf4d7c0b19cd3fa00c2e59d86ef6d4304b2b559243ef499b  dist/chrome-extension/manifest.json
77e6bc2b39d3338b8c313f26d3e120f82b9abee8fd3a8e52901a1b2e34e6b98e  dist/chrome-extension/options.html
f0ebccf06e7d3af20a4b4111bb09fb9715149d0aed7d2f92b6e84efd938d2b8f  dist/chrome-extension/options.js
b22fb9c175fada843912c9b1655a645b96d3f083c668b36177fb5f3689f0c0ea  dist/chrome-extension/settings.js
ed3f5cbf36255a30e95e6fa5a02efd92b27f85c5910872bfc2e438067412b6ff  dist/dsh-chatdeepseek-bridge/README.md
9e90d70db0a1af05cabe163702ea0b07c6a2662aefd6054a35d3db700df9dc4d  dist/dsh-chatdeepseek-bridge/cordis.patch.example.yml
2bdd3606954213c1433daf03e36c47620aa72bb03a1c17852bad1ad67d841a7f  dist/dsh-chatdeepseek-bridge/icon.svg
3c922b9fc9bc6ae5ef84309627ad75a7cabe1cb967027b49bb75673111cd446b  dist/dsh-chatdeepseek-bridge/index.js
350b74b83af6b4c0302f0c6a7c952786fb260b89ab9150239aaf5c47b8191fce  dist/dsh-chatdeepseek-bridge/locale/en.json
42225abc85b326419cdff3ab278dc95e09553aff33637577f0b8f5ad72b1d172  dist/dsh-chatdeepseek-bridge/locale/ru.json
cee4a48c588a1eef1c79d260bbe4829da1f9ad9d9647e2acb954670b5fb89fe9  dist/dsh-chatdeepseek-bridge/package.json
d5036e80758cb61e0353a7225c9f47f92a782a62c3791972b3efd7ca03556cba  dist/install.sh
4468caa6e029fc1dc3d363f126d1cab9c00abc16595910bdb672395aabc55f5a  dist/uninstall.sh
ed3f5cbf36255a30e95e6fa5a02efd92b27f85c5910872bfc2e438067412b6ff  dsh-chatdeepseek-bridge/README.md
0aaddc104596af4712b0a2d419ab234066ccf31242501c4f5b8ff110e04cdded  dsh-chatdeepseek-bridge/cordis.patch.example.yml
2bdd3606954213c1433daf03e36c47620aa72bb03a1c17852bad1ad67d841a7f  dsh-chatdeepseek-bridge/icon.svg
3c922b9fc9bc6ae5ef84309627ad75a7cabe1cb967027b49bb75673111cd446b  dsh-chatdeepseek-bridge/index.js
350b74b83af6b4c0302f0c6a7c952786fb260b89ab9150239aaf5c47b8191fce  dsh-chatdeepseek-bridge/locale/en.json
42225abc85b326419cdff3ab278dc95e09553aff33637577f0b8f5ad72b1d172  dsh-chatdeepseek-bridge/locale/ru.json
cee4a48c588a1eef1c79d260bbe4829da1f9ad9d9647e2acb954670b5fb89fe9  dsh-chatdeepseek-bridge/package.json
2468a7cba0b4e20924796882eeb936403459a381b30ce4737a83a530a28be06f  package.json
9b29798af9768a282bbf2719e52379dd76528dffffb205772c21cd099ee15326  pnpm-lock.yaml
d28efb45716cc1d12abe71018637e9c0af085055e305f37a027ec2c5a991fc46  scripts/html-fixtures/last-answer.html
cd1e98c89d2459159df728cd904a4a8652dad451e05d92060744e2159f09a3ce  scripts/html-fixtures/last-request.html
e51a0012a42a7504e00b4340b506e20579e3f1439a447847966e47f7c224b31b  scripts/html-fixtures/selection.html
28e8ebb38d0a071389fccda83a2947bde36413f987b5f69b427394bc8339128f  scripts/html-fixtures/whole-dialog.html
540c7f7ada6409a4bd039db9ea8dc59b1dba68dda9e42715e8d9f3b0218ae81a  scripts/test.sh
67a342f3e0636c8bdd629428c526625c99de6d53bc647735d0c1d3be38effeec  tests/bridge.test.mjs
d19016a85a110234eac975b7adc7ebb0dd4ced1ba5f723fa6ece3c19f7af4870  tests/content.test.mjs
1d89de27517e3df97d02ff2dad65e787f5730a90f3d34baf379cdb75bd024f6f  tests/settings.test.mjs
```

### Вынос ZIP и sidecar из Git в GitHub Release (2026-12-18)

ZIP и sidecar вынесены из индекса Git командой `git rm --cached` и перенесены в
`releases/`: `.gitignore` теперь содержит `*.zip`, `*.zip.sha256` и `releases/`.
Сами артефакты не изменены: SHA-256 ZIP —
`4bac1feeaacb660117e13b3685ca7e493cfcda6c8f32a7359e2c29abc9f8feaa`, SHA-256
sidecar — `97a4b0e346bfb2ce6f6c84ab11270c98ab6c8f176b165ece2a1de6bc9932b9e1`.
Они приложены к черновому GitHub Release тега `v1.4.0-macos-final-dist2` в
приватном репозитории `matelumatik-web/chatdeepseek-harness-bridge` и в
git-дереве отсутствуют. Контрольный прогон `./scripts/test.sh` после переноса —
**27/27**, fail 0. Исходники, `dist/`, тесты, скрипты и README не изменялись
(кроме этого аудита и `.gitignore`). Корневой `README.md` на ZIP не ссылается;
`dist/README-INSTALL.md` описывает только распаковку скачанного ассета.

### SHA-256-срез после выноса артефактов в Release (2026-12-18)

Все 43 файла из git-дерева этого среза, кроме самого `AUDIT_REPORT.md`
(самоописание). ZIP и sidecar в него не входят. Снимок снят до финального
commit; проверьте `git rev-parse v1.4.0-macos-final-dist2^{commit}`.

```text
0af42a12e8d31af2458df594ed7b96df045ea740760d987dbb82311e880a39ba  .gitignore
80f633408af494404fee5aa367346e707ffab54fa1983666cc98f2d81fcfe146  README.md
095e6df9ef7693e6f6fdbbc2e0457251a54f04295957e21969d4212c1b1eaaae  chrome-extension/background.js
94334775633d67c47461d3ec3fe8ee9b9d746ad408e7dc052532857d30bf0ea5  chrome-extension/config.js
7fecc43bb00859704f039d8ea696aaa5d9f01e4942095ac8c1898931a2ef4517  chrome-extension/content.js
7894a20e9b8fd9b4cf4d7c0b19cd3fa00c2e59d86ef6d4304b2b559243ef499b  chrome-extension/manifest.json
77e6bc2b39d3338b8c313f26d3e120f82b9abee8fd3a8e52901a1b2e34e6b98e  chrome-extension/options.html
f0ebccf06e7d3af20a4b4111bb09fb9715149d0aed7d2f92b6e84efd938d2b8f  chrome-extension/options.js
b22fb9c175fada843912c9b1655a645b96d3f083c668b36177fb5f3689f0c0ea  chrome-extension/settings.js
9c627c7f791fbe55b1a0400c6c6f9f1b3d42cac8047bc4f77d0754de5d41ff07  dist/README-INSTALL.md
095e6df9ef7693e6f6fdbbc2e0457251a54f04295957e21969d4212c1b1eaaae  dist/chrome-extension/background.js
94334775633d67c47461d3ec3fe8ee9b9d746ad408e7dc052532857d30bf0ea5  dist/chrome-extension/config.js
7fecc43bb00859704f039d8ea696aaa5d9f01e4942095ac8c1898931a2ef4517  dist/chrome-extension/content.js
7894a20e9b8fd9b4cf4d7c0b19cd3fa00c2e59d86ef6d4304b2b559243ef499b  dist/chrome-extension/manifest.json
77e6bc2b39d3338b8c313f26d3e120f82b9abee8fd3a8e52901a1b2e34e6b98e  dist/chrome-extension/options.html
f0ebccf06e7d3af20a4b4111bb09fb9715149d0aed7d2f92b6e84efd938d2b8f  dist/chrome-extension/options.js
b22fb9c175fada843912c9b1655a645b96d3f083c668b36177fb5f3689f0c0ea  dist/chrome-extension/settings.js
ed3f5cbf36255a30e95e6fa5a02efd92b27f85c5910872bfc2e438067412b6ff  dist/dsh-chatdeepseek-bridge/README.md
9e90d70db0a1af05cabe163702ea0b07c6a2662aefd6054a35d3db700df9dc4d  dist/dsh-chatdeepseek-bridge/cordis.patch.example.yml
2bdd3606954213c1433daf03e36c47620aa72bb03a1c17852bad1ad67d841a7f  dist/dsh-chatdeepseek-bridge/icon.svg
3c922b9fc9bc6ae5ef84309627ad75a7cabe1cb967027b49bb75673111cd446b  dist/dsh-chatdeepseek-bridge/index.js
350b74b83af6b4c0302f0c6a7c952786fb260b89ab9150239aaf5c47b8191fce  dist/dsh-chatdeepseek-bridge/locale/en.json
42225abc85b326419cdff3ab278dc95e09553aff33637577f0b8f5ad72b1d172  dist/dsh-chatdeepseek-bridge/locale/ru.json
cee4a48c588a1eef1c79d260bbe4829da1f9ad9d9647e2acb954670b5fb89fe9  dist/dsh-chatdeepseek-bridge/package.json
d5036e80758cb61e0353a7225c9f47f92a782a62c3791972b3efd7ca03556cba  dist/install.sh
4468caa6e029fc1dc3d363f126d1cab9c00abc16595910bdb672395aabc55f5a  dist/uninstall.sh
ed3f5cbf36255a30e95e6fa5a02efd92b27f85c5910872bfc2e438067412b6ff  dsh-chatdeepseek-bridge/README.md
0aaddc104596af4712b0a2d419ab234066ccf31242501c4f5b8ff110e04cdded  dsh-chatdeepseek-bridge/cordis.patch.example.yml
2bdd3606954213c1433daf03e36c47620aa72bb03a1c17852bad1ad67d841a7f  dsh-chatdeepseek-bridge/icon.svg
3c922b9fc9bc6ae5ef84309627ad75a7cabe1cb967027b49bb75673111cd446b  dsh-chatdeepseek-bridge/index.js
350b74b83af6b4c0302f0c6a7c952786fb260b89ab9150239aaf5c47b8191fce  dsh-chatdeepseek-bridge/locale/en.json
42225abc85b326419cdff3ab278dc95e09553aff33637577f0b8f5ad72b1d172  dsh-chatdeepseek-bridge/locale/ru.json
cee4a48c588a1eef1c79d260bbe4829da1f9ad9d9647e2acb954670b5fb89fe9  dsh-chatdeepseek-bridge/package.json
2468a7cba0b4e20924796882eeb936403459a381b30ce4737a83a530a28be06f  package.json
9b29798af9768a282bbf2719e52379dd76528dffffb205772c21cd099ee15326  pnpm-lock.yaml
d28efb45716cc1d12abe71018637e9c0af085055e305f37a027ec2c5a991fc46  scripts/html-fixtures/last-answer.html
cd1e98c89d2459159df728cd904a4a8652dad451e05d92060744e2159f09a3ce  scripts/html-fixtures/last-request.html
e51a0012a42a7504e00b4340b506e20579e3f1439a447847966e47f7c224b31b  scripts/html-fixtures/selection.html
28e8ebb38d0a071389fccda83a2947bde36413f987b5f69b427394bc8339128f  scripts/html-fixtures/whole-dialog.html
540c7f7ada6409a4bd039db9ea8dc59b1dba68dda9e42715e8d9f3b0218ae81a  scripts/test.sh
67a342f3e0636c8bdd629428c526625c99de6d53bc647735d0c1d3be38effeec  tests/bridge.test.mjs
d19016a85a110234eac975b7adc7ebb0dd4ced1ba5f723fa6ece3c19f7af4870  tests/content.test.mjs
1d89de27517e3df97d02ff2dad65e787f5730a90f3d34baf379cdb75bd024f6f  tests/settings.test.mjs
```

---

## 1. Краткий вывод

Мост состоит из двух независимых половин:

1. **Chrome-расширение** читает выбранный пользователем текст из открытого диалога на `https://chat.deepseek.com`, показывает его в редактируемой панели и отправляет в service worker расширения.
2. **DSH host-плагин** принимает JSON по отдельному loopback-HTTP-порту и ставит полученный текст в очередь одной заранее закреплённой существующей сессии DSH. Затем расширение отдельным запросом просит активировать окно DSH.

Ключевые свойства, подтверждаемые кодом:

- у моста **нет обратного канала**: ответы DSH не возвращаются в чат DeepSeek;
- передаётся только **текст**. Вложения, изображения и блоки рассуждений не передаются;
- плагин не вызывает создание, переименование, форк или изменение пресета сессии; он использует только `sessionController.list`, `sessionController.prompt` и список архивных ID;
- сервер слушает только `127.0.0.1` и проверяет общий bearer-токен в заголовке `x-dsh-bridge-token`;
- маршрут и целевая сессия фиксированы конфигурацией; параметра «создать новую сессию» в API нет;
- у расширения минимальные разрешения: `storage` и HTTP-доступ только к loopback; нет `tabs`, `activeTab`, доступа к произвольным сайтам или внешним API.

**Главный остаточный риск.** Владение токеном фактически равно возможности добавить произвольный текст в сессию DSH, у которой есть обычные инструменты и её собственные разрешения. Если сессия может выполнять команды или менять файлы без ручного подтверждения, компрометация токена или контекста расширения имеет высокую ценность для атакующего. В рамках модели «одна доверенная локальная машина, один пользователь» это осознанно выбранный компромисс; для многопользовательского или публичного использования текущую схему переносить нельзя.

TL;DR для ревьюера: искать прежде всего (1) утечку/подмену общего токена, (2) обход аутентификации через loopback/CORS/DNS rebinding, (3) возможность страницы `chat.deepseek.com` управлять DOM-панелью, (4) дубли при повторной отправке, (5) неполное чтение виртуального списка сообщений. Детали — в разделах 6–7.

---

## 2. Что физически установлено

| Часть | Исходники | Где используется |
| --- | --- | --- |
| Chrome-расширение | `chrome-extension/` | Chrome загрузил распакованным из этого каталога. В `Secure Preferences` профиля: `location=4` (unpacked), `from_webstore=false`, активные разрешения соответствуют `manifest.json` |
| DSH host-плагин | `dsh-chatdeepseek-bridge/` | В профиле DSH указан как локальная зависимость `link:`; `~/.dsh/profiles/desktop/node_modules/@local/dsh-chatdeepseek-bridge` — символическая ссылка на этот каталог |
| Конфигурация плагина | `dsh-chatdeepseek-bridge/cordis.patch.yml` | Вставляет bundle с `token`, `sessionId`, `maxBodyBytes`, `port` |
| Точка входа DSH | `dsh-chatdeepseek-bridge/index.js` | `apply(ctx, rawConfig)` создаёт HTTP-сервер внутри процесса DSH; отдельного демона мост не запускает |

В срезе `lsof` показал один IPv4-listener `127.0.0.1:52723` у уже работающего приложения DeepSeek; это согласуется с тем, что сервер создаётся внутри host-плагина. Каталог `scripts/` пуст; файлов тестов или CI в поставке нет.

Нужно учитывать, что симлинк установленного плагина записан как путь в нижнем регистре (`~/Documents/chatdeepseek-harness-bridge/...`), а фактический каталог — `ChatDeepSeek-Harness-bridge`. На используемой macOS APFS это работает из-за регистронезависимости; на регистрозависимой ФС такой проверенный здесь путь без исправления не откроется.

---

## 3. Сквозной поток данных

```text
chat.deepseek.com (DOM вкладки)
        │  чтение .ds-message / выделения / прокрутка .ds-virtual-list
        ▼
content.js (isolated world, Shadow DOM-панель)
        │  chrome.runtime.sendMessage({type:"dsb/handoff", payload})
        ▼
background.js (service worker расширения)
        │  chrome.storage.local → endpoint, token
        │  fetch POST {endpoint}/chatdeepseek-bridge/handoff
        │  заголовок x-dsh-bridge-token
        ▼
127.0.0.1:52723 → index.js (host-плагин в процессе DSH)
        │  sessionController.list() → найти sessionId
        │  workspaceRegistry.archivedSessionIds → проверить архив
        │  sessionController.prompt({mode:"queue", content:[text]})
        ▼
закреплённая существующая сессия DSH → обычная очередь агента
```

Отдельная цепочка активации: `content.js → background.js → POST /chatdeepseek-bridge/activate → index.js → /usr/bin/open -b com.deepseek.dsh` (на macOS). Команда не передаёт текст и не выбирает сессию в UI: сообщение уже положено в нужную сессию через `sessionId`.

### Что передаётся

| Данные | Кто формирует | Путь | Сохраняет ли мост |
| --- | --- | --- | --- |
| `text` | пользователь в `textarea` после чтения DOM или ручной правки | JSON body → `sessionController.prompt` | Сам плагин файлов не пишет; DSH, как обычно, сохраняет сообщение в истории целевой сессии. На host текст обрезается по краям через `.trim()` |
| `title`, `source.url`, `source.title` | `content.js:460–463` | В том же JSON до loopback-сервера | `index.js` их не читает и не передаёт в `prompt`; в целевой текст они не попадают |
| `x-dsh-bridge-token` | service worker из настроек | HTTP-заголовок | В логах моста не пишется; хранится в `config.js` / `cordis.patch.yml`, может также храниться в `chrome.storage.local` |
| Результат чтения | `status`-ответ | Только обратно расширению | Содержит ID, title, cwd, `running`, `archived`, `present`, `ready` |
| Ответы DeepSeek, рассуждения, вложения | — | Не передаются | В тексте могут остаться только подписи вложений, если они есть в DOM |

Ответ DSH в исходный чат DeepSeek не возвращается. Это односторонняя доставка запроса, а не двусторонняя синхронизация диалога.

---

## 4. Chrome-расширение

### 4.1. Manifest и границы разрешений

`chrome-extension/manifest.json`:

- Manifest V3, version `1.7.0`, background — module service worker `background.js`;
- `permissions: ["storage"]` — только локальное хранилище расширения;
- `host_permissions: ["http://127.0.0.1/*", "http://localhost/*"]` — сетевой доступ только к loopback-адресам (любой порт);
- content script только для `https://chat.deepseek.com/*`, `run_at: document_idle`, без `all_frames` — вставляется только в top-level фрейм;
- `options_ui` открывает settings-страницу, `action.onClicked` открывает её же;
- внешних библиотек, CDN, аналитики и remote code нет.

Токен не попадает в content script. Страница получает только DOM-интерфейс; сетевой вызов и заголовок с токеном выполняет service worker. Это правильная граница: JavaScript страницы DeepSeek не должен видеть `chrome.storage` или объект `chrome.runtime`.

### 4.2. Чтение сообщений и режимы

`content.js` инжектируется в isolated world, создаёт `div` с Shadow DOM (`mode: "open"`, строки 14–21) и только статический HTML интерфейса (23–138). Динамические данные записываются через `textContent` / `value`; конкатенации недоверенного текста в HTML нет.

Режимы выбора:

| Режим | Как формируется | Где в коде |
| --- | --- | --- |
| последний запрос | последний элемент `.ds-message`, у которого нет `.ds-assistant-message-main-content`, то есть эвристикой отнесённый к пользователю | `lastTextsFromDom`, 254–266 |
| последний ответ DeepSeek | последний `.ds-message` с `.ds-assistant-message-main-content`; берётся его основной текст, без блока рассуждений | `messageTextOf`, 231–239 |
| весь диалог | элементы `.ds-message`, обёрнутые в `[Пользователь]` / `[DeepSeek]`; при наличии виртуального списка выполняется до 15 проходов прокрутки к началу | `buildTranscript` 241–248, `collectWholeConversation` 281–301 |
| выделенный текст | `window.getSelection().toString().trim()`; вариант появляется только при длине ≥ 5 символов | `openPanel`, 419–427 |

При открытии без выделения панель выбирает режим по роли последнего распознанного сообщения: если последним ответил DeepSeek — «последний ответ», иначе «последний запрос» (`collect`, 361–388). Для «последнего ответа»/«запроса» при прокрученном вверх виртуальном списке код сначала доскролливает вниз, ждёт 600 мс, читает DOM и возвращает прежний `scrollTop` (`collectLastTexts`, 268–279).

В текст сообщения не добавляется собственная инструкция или URL: `composePrompt` возвращает transcript без изменений (`content.js:250–252`). Пользователь может отредактировать итог в `textarea`; на сервер уходит именно то, что показано в поле, кроме обрезки крайних пробелов на host.

### 4.3. Интерфейс и отправка

- Плавающая кнопка `→ Harness` открывает панель в фиксированном Shadow DOM. Содержимое страницы не перерисовывается.
- После открытия параллельно проверяются `status` и читается чат. Кнопка отправки активна только при `connectionState === 'ok'`, непустом тексте, отсутствии текущей отправки и незавершённой операции.
- `submit` (`content.js:449–488`) вызывает `chrome.runtime.sendMessage({type: "dsb/handoff", payload})`. В payload, кроме `text`, отправляются `title`, `source.url`, `source.title`. Повторный клик во время отправки блокируется флагом `busy`; после успеха `completed=true`, поля блокируются.
- После успешного handoff вызывается `closeAndActivate` (490–511): отдельный `dsb/activate`; при успехе панель закрывается. Если активация не удалась, запрос уже доставлен; панель остаётся с предупреждением и кнопкой «Открыть Harness» для повтора активации.
- При закрытии панели выполняется `pendingCollect++`, чтобы отбросить незавершённые результаты чтения (`closePanel`, 443–447).
- Escape закрывает панель; ошибки отображаются через `textContent` в `role="status"` / `aria-live`.

### 4.4. Сообщения service worker и настройки

`background.js` принимает только четыре типа сообщений: `dsb/status`, `dsb/handoff`, `dsb/activate`, `dsb/options` (строки 104–127). URL-ы маршрутов и преобразование ответа — там же (4–6, 22–102).

Настройки — одна запись `dshChatBridge.settings` в `chrome.storage.local`:

- `endpoint` по умолчанию `http://127.0.0.1:52723`;
- `token` по умолчанию совпадает с `cordis.patch.yml`;
- пустые сохранённые строки заменяются значениями по умолчанию; значения из `chrome.storage.local` имеют приоритет;
- options-страница сохраняет непустые значения, удаляет концевые `/` у endpoint и сохраняет токен как password-поле. «Проверить» сначала сохраняет, затем вызывает `dsb/status`.

При ошибке сети `background.js` возвращает русскоязычное сообщение о недоступности; при HTTP-ошибке — `data.message` сервера. Он не подставляет HTML-ошибку в DOM: `content.js` пишет только `textContent`.

---

## 5. DSH host-плагин

### 5.1. Конфигурация и жизненный цикл

`dsh-chatdeepseek-bridge/index.js` экспортирует `name`, `inject: ['sessionController', 'workspaceRegistry']` и `apply`. Версия константой — `1.2.0` (`index.js:26`). Параметры из `cordis.patch.yml`:

| Ключ | Значение в срезе | Назначение |
| --- | --- | --- |
| `token` | секрет, 48 hex-символов (24 байта), в отчёте не приводится | обязательный bearer-токен; код требует строку длиной ≥ 8 |
| `sessionId` | `<REPLACE_WITH_EXISTING_SESSION_ID>` | существующая целевая сессия; обязательна |
| `maxBodyBytes` | `1000000` | потолок всего JSON-тела запроса в байтах |
| `port` | `52723` | порт loopback-сервера |

`apply` создаёт HTTP-сервер (`createServer`), вешает обработчики и регистрирует закрытие через `ctx.effect` (`index.js:296–311`). При выгрузке/отключении плагина вызываются `server.close()` и `server.closeAllConnections()`. Собственных таймеров, фоновых задач или записи файлов у плагина нет; единственная дочерняя команда — активация окна ОС.

Важная эксплуатационная деталь: `server.listen(...)` асинхронный, а строка `ready at ...` логируется сразу после вызова, до события `listening`. Ошибка `EADDRINUSE` только передаётся в `ctx.logger.warn` обработчиком `server.on('error')`; состояние готовности плагина из-за этого не меняется. В рабочем срезе порт фактически слушается, но при конфликте порта расширение увидит «Harness недоступен», а не структурированную причину.

### 5.2. Транспорт, аутентификация и CORS

`server.listen(config.port, '127.0.0.1')` — только IPv4 loopback, не `0.0.0.0`. Перед маршрутизацией каждый запрос проверяется по `req.socket.remoteAddress`: допустимы `127.0.0.1`, `::1`, `::ffff:127.0.0.1` (`isLoopback`, 82–85). Фактически listener IPv4, поэтому LAN-клиент до сервера не доходит; проверка адреса — дополнительная защита.

Аутентификация (`authorized`, 87–92): только заголовок `x-dsh-bridge-token`; сравнение с ожидаемым значением через `crypto.timingSafeEqual` после проверки длины. Токен не принимается из query/cookie/body. Неверный или отсутствующий токен даёт HTTP 401.

`OPTIONS` обрабатывается **до** проверки токена и возвращает 204 для любого пути. В JSON-ответах `send()` (включая 401 и ошибки) выставляется `Access-Control-Allow-Origin: *`, разрешены заголовок `x-dsh-bridge-token` и методы GET/POST/OPTIONS; `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Content-Type: application/json; charset=utf-8`. Проверки `Origin` или `Host` в коде нет. Это позволяет любому браузерному origin, который может достучаться до loopback, читать ответы и проходить preflight, если у него есть токен. Без токена меняющие запросы всё равно получают 401, а `OPTIONS` только подтверждает наличие слушателя.

### 5.3. Маршруты

Все маршруты начинаются с `/chatdeepseek-bridge`.

| Метод и путь | Токен | Что делает | Ответ |
| --- | --- | --- | --- |
| `OPTIONS` любой путь | не требуется | CORS preflight | 204, без тела |
| `GET .../status` | требуется | `sessionController.list({})` → искать `sessionId`; проверить архив | 200 `{ok:true, plugin, version, address, ready, session:{id,present,archived,title,running,cwd}}`; при ошибке list — всё равно 200, `ready:false`, `sessionError` |
| `POST .../handoff` | требуется | проверить JSON и текст, найти сессию, проверить архив, вызвать `prompt` | 200 `{ok:true, sessionId, title}`; ошибки — 400/409/413/502 (непредвиденное — 500) |
| `POST .../activate` | требуется | активировать уже работающее окно DSH | 200 `{ok:true, activated:true, app:"DeepSeek Harness"}` или 502 (непредвиденное — 500) |
| другой авторизованный запрос | требуется | — | 404 `not-found` |

Ответы об ошибках — JSON `{ok:false, error, message, ...extra}`; для `bad(...)` добавляется `sessionId`, если ошибка относится к конкретной сессии. Неавторизованный запрос получает 401 `{ok:false,error:"unauthorized",message:...}` и не раскрывает список сессий.

Тело читается `readJson` (120–139): суммарный размер чанков ограничен `maxBodyBytes`; при превышении выбрасывается 413. Принимается только JSON-объект (не массив, не primitive); пустое тело — 400. Затем `handoff` берёт только `payload.text`, приводит к строке и `.trim()`; пустой результат — 400. Дополнительные поля игнорируются. Лимит действует на всё тело, включая JSON-обёртку и `title`/`source`, поэтому текст чуть меньше 1 МБ может не поместиться.

### 5.4. Доставка в сессию и инварианты

В `handoff` (183–233):

1. `findTargetSession()` — `ctx.sessionController.list({}, AbortSignal.timeout(5000))`, совпадение `item.sessionId === config.sessionId`. По контракту DSH этот `list` только читает видимые сессии и не возобновляет агента.
2. Проверка `ctx.workspaceRegistry.archivedSessionIds.includes(config.sessionId)`; отсутствие сессии → 409 `target-session-not-found`, архив → 409 `target-session-archived`.
3. `ctx.sessionController.prompt({ requestId: randomUUID(), sessionId: config.sessionId, mode: 'queue', content: [{type: 'text', text}], clientTimeZone })` с таймаутом 30 с. По контракту DSH `prompt` допускает один prompt, при необходимости возобновляя сессию; `requestId` — новый UUID на каждый HTTP-вызов.
4. Успех означает только принятие в очередь (`accepted: true`), не завершение хода и не ответ модели.

Плагин **не** вызывает `sessionController.create/rename/fork/selectModel/cancel/updateQueue` и не меняет настройки сессии. Он также не создаёт новую сессию при промахе `sessionId`: возвращает 409. Ранее зафиксированные в README проверки утверждали, что число сессий не изменилось после handoff; в этом проходе handoff не воспроизводился.

`requestId` нигде не сохраняется как ключ идемпотентности и не возвращается клиенту. Повтор после потерянного ответа/таймаута создаст новый UUID и может поставить тот же текст второй раз. Режим `queue` при занятой сессии — ожидаемое поведение: запрос ждёт, а не перебивает текущий ход.

### 5.5. Активация окна

`activateAgentWindow` (`index.js:44–64`) выбирает команду по `process.platform`:

- macOS: `/usr/bin/open -b com.deepseek.dsh`, timeout 8 с;
- Windows: `powershell.exe -NoProfile -NonInteractive -Command "...WScript.Shell.AppActivate('DeepSeek Harness')..."`, timeout 8 с;
- Linux: `wmctrl -a "DeepSeek Harness"`, timeout 8 с.

Аргументы фиксированы, пользовательский текст в команду не попадает; shell не используется (`execFile`, не `exec`). На macOS успешный код выхода означает, что ОС приняла запрос на активацию; это не проверка, что окно действительно на переднем плане и не новая ли это копия. `activated:true` поэтому — оптимистичный ответ, а не измеренное состояние. На других ОС наличие `wmctrl` / поведение PowerShell в этом стенде не проверялись.

Если handoff уже вернул 200, а `/activate` вернул ошибку, сообщение остаётся в очереди; расширение предлагает повторить именно активацию. Это ожидаемый сценарий частичного успеха.

---

## 6. Модель угроз и проверки безопасности

### 6.1. Активы и доверенные стороны

| Актив | Почему важен |
| --- | --- |
| Возможность поставить prompt в целевую сессию | Это выполнение задачи агентом с инструментами DSH и его разрешениями; фактически главный привилегированный ресурс |
| Общий токен | Даёт доступ к status/handoff/activate на loopback |
| Содержимое диалога DeepSeek | Передаётся третьей локальной компоненте; расширение читает весь DOM диалога, даже если пользователь выберет только часть |
| Возможность перевести фокус на DSH | Небольшой UI-эффект, доступен только с токеном |

Доверенные контексты по замыслу: браузерный профиль пользователя и установленное расширение, локальный процесс DSH, ОС пользователя. Не доверенная, но неизбежно читаемая граница — JavaScript самого `chat.deepseek.com`: он находится в том же DOM, что и open Shadow Root панели, хотя не имеет доступа к isolated world content script и к `chrome.*`.

### 6.2. Что уже реализовано как защита

| Контроль | Реализация | Замечание |
| --- | --- | --- |
| Недоступность с LAN | bind `127.0.0.1`, проверка remote address | Верно для IPv4-loopback; сетевого TLS нет, но трафик не покидает хост |
| Аутентификация | обязательный случайный bearer в заголовке, `timingSafeEqual` | Токен текущий — 24 случайных байта; но минимум по коду — 8 символов |
| Ограничение входа | 1 МБ на JSON, проверка объекта, только строковый `text` | Заголовок `Content-Type` не валидируется; для localhost это не критично |
| Наименьшие привилегии расширения | `storage`; сеть только loopback; content script только на chat.deepseek.com | Нет доступа к вкладкам/истории и произвольным сайтам |
| Защита от XSS в панели | статический `innerHTML` один раз; внешние значения — только `textContent`/`value` | Внешний текст не интерполируется в HTML |
| Без произвольного исполнения на host | текст идёт в типизированный `prompt(content:[{type:"text"}])`; shell-команд с пользовательскими аргументами нет | Агент DSH может сам решать, что делать с текстом, — это и есть цель моста |
| Отсутствие утечки текста в логи моста | `console`/fs-log вызовов с payload в `index.js` нет; логируются только ошибки и готовность | DSH штатно сохраняет сообщение в истории сессии |
| Разовая сессия и отсутствие создания | только `list` + `prompt`; конфигурационный `sessionId`; 409 при промахе | Создание сессии кодом не предусмотрено |

### 6.3. Замечания и остаточные риски

Ниже — не подтверждённые эксплойты, а выводы из статического анализа, которые следует закрыть или явно принять. В рамках одно-пользовательской локальной модели путей, дающих удалённое выполнение без какого-либо доверенного контекста, не обнаружено; это не гарантия безопасности.

| ID | Наблюдение | Влияние / условия | Оценка |
| --- | --- | --- | --- |
| R-01 | Токен — статический секрет в двух файлах исходников; `config.js` входит в поставку расширения. Проверяется только длина ≥ 8 | Любой, кто читает файлы пользователя/бэкап или получает доступ к контексту расширения, может отправлять произвольные prompt в целевую сессию. Для локального одного пользователя это принятая модель; для распространения сборки с одним токеном — нет | Средне, by design |
| R-02 | `Access-Control-Allow-Origin: *` на всех ответах, публичный `OPTIONS` для любого пути, нет проверки `Origin`/`Host` | При знании токена запросы можно делать из любого браузерного origin и читать результат; без токена меняющие действия заблокированы (401), но сам факт listener можно обнаружить. CORS-«звёздочка» шире, чем нужно одному расширению | Средне, defense-in-depth |
| R-03 | Shadow Root открыт (`mode:"open"`), обработчики кликов не проверяют `event.isTrusted`; страница может менять DOM и синтезировать события | Скомпрометированный скрипт `chat.deepseek.com` или XSS там может сам открыть панель, подставить текст и инициировать отправку, то есть действовать от имени пользователя. Токен при этом не читается. Это расширяет последствия компрометации chat.deepseek.com | Средне при модели «страница DeepSeek доверенная» |
| R-04 | Нет идемпотентного ключа/дедупликации: новый `randomUUID()` на каждый вызов, в ответе ID запроса нет | Потеря ответа, таймаут 30 с или повторное открытие панели → повторная отправка создаёт второе сообщение в очереди. Защита `busy/completed` действует только в пределах одной панели | Средне для надёжности |
| R-05 | Чтение истории — эвристики по `.ds-message`, `.ds-assistant-message-main-content`, `.ds-virtual-list`; «весь диалог» ограничен 15 проходами и считает успехом даже стабилизацию не к первому изменению, а после лимита | Изменение вёрстки DeepSeek, лениво подгружаемая история или очень длинный чат могут дать неполный/неверный текст или роли. Есть только предварительный просмотр пользователем, автоматической проверки полноты нет | Средне функционально |
| R-06 | Внутренний `dsh-chatdeepseek-bridge/README.md:34–37` описывает несуществующую обёртку («короткая инструкция, транскрипт, URL/title»), а корневой README называет старое название сессии | Вводит в заблуждение ревьюера/пользователя. Фактически `composePrompt` — тождественная функция, host берёт только `text`; живой title сессии в срезе — «Мост DeepSeek — Harness: передача запросов» | Низко: документация |
| R-07 | Асинхронный `listen` и лог «ready» до `listening`; ошибка bind только логируется; порт/`maxBodyBytes` не валидируются по диапазону/энтропии; `token` минимум 8 символов | Конфликт порта даёт работающий плагин без endpoint без структурированного статуса; слабый вручную заданный токен возможен. Текущий токен 48 hex-символов, порт слушается | Низко |
| R-08 | Нет git-репозитория, тестов, CI и формального baseline | Невозможно доказать, какой код был проверен, по одному commit; регрессии не ловятся автоматически. В отчёте ниже дан SHA-256-срез | Низко, процесс |
| R-09 | Успешные handoff не образуют отдельного аудиторского журнала с вызывающей стороной/исходным URL; есть только штатная история сообщений DSH и warn-логи ошибок | Трудно разобрать, кто и когда инициировал конкретный handoff при инциденте. В сообщении нет source-метаданных, а requestId не возвращается | Низко |
| R-10 | `endpoint` в настройках расширения — произвольная непустая строка; проверяется только отсутствие пустоты и хвостовых `/` | Пользователь может направить запрос вместе с токеном на другой локальный сервис. `host_permissions` ограничивает адресаты loopback, но не конкретный порт. Это скорее ошибка конфигурирования | Низко |
| R-11 | `status` возвращает HTTP 200 и `ok:true` даже если `list` упал; нужно смотреть `ready:false` и `sessionError` | Клиент, проверяющий только HTTP-код, сочтёт сервис исправным. Текущее расширение проверяет `ready` и показывает warn | Низко, API-семантика |

Отдельно: сам факт передачи произвольного текста из внешнего обсуждения в агента с инструментами — **prompt injection by design**. Мост не санитизирует и не должен интерпретировать содержание; политика подтверждений целевой сессии остаётся единственным барьером для опасных действий. В этом срезе конфигурация разрешений сессии не проверялась.

### 6.4. Что проверить независимому аудитору

1. Проследить отсутствие путей, кроме `sessionController.prompt`, меняющих состояние DSH (grep по `ctx.sessionController` и `sessionController.`).
2. Проверить, что токен нигде не попадает в content script, DOM панели, URL, логи или историю сессии.
3. Проверить `OPTIONS`/CORS и поведение сервера при чужом `Origin`, при DNS-имени, указывающем на `127.0.0.1`, и при неверной длине/кодировке токена.
4. Проверить поведение при обрыве соединения после принятия prompt — воспроизводится ли дубль (R-04).
5. Проверить, доступен ли Shadow Root скрипту страницы и может ли он синтезировать полный сценарий отправки (R-03); здесь это только статический вывод.
6. Проверить на реальной целевой сессии, что её разрешения/пресет не меняются, а `mode:"queue"` не обходит подтверждения и не исполняет текст вне обычной очереди.
7. Сверить хэши файлов с разделом 8 и просмотреть diff после любого исправления.

---

## 7. Эксплуатация, отказы и ограничения

| Ситуация | Наблюдаемое поведение по коду |
| --- | --- |
| DSH выключен / плагин отключён | `fetch` в service worker не проходит; `background.js` возвращает «Harness недоступен…», кнопка отправки блокируется |
| Неверный токен | HTTP 401; расширение показывает сообщение о несовпадении токена; `handoff` не выполняется |
| Другой порт в настройках | расширение обращается по своему endpoint; при несовпадении — сетевой отказ; в UI есть «↻» для повторной проверки |
| Сессия отсутствует | `status.ready=false`; `handoff` → 409 `target-session-not-found`; новая сессия не создаётся |
| Сессия в архиве | `status.ready=false`, `session.archived=true`; `handoff` → 409 `target-session-archived` (если сессия ещё присутствует в списке видимых; иначе сработает not-found) |
| Ошибка `sessionController.list` | `status` → HTTP 200 с `ready:false` и `sessionError`; `handoff` → 502 `session-list-failed` |
| Сессия занята | `mode:"queue"` — успешное принятие в очередь; время исполнения не гарантируется |
| Ошибка `prompt` | 502 `prompt-failed`, подробность ошибки в `message` |
| Текст пуст / JSON не объект / больше 1 МБ | 400 `empty-text` / 400 `invalid-json` / 413 `body-too-large` |
| Окно не активировалось | 502 `activate-failed`; handoff уже успешен, панель остаётся и предлагает повторить активацию |
| Ответ HTTP потерян после принятия prompt | клиент видит сетевую ошибку; сервер уже мог принять сообщение; повтор → возможен дубль (R-04) |
| Закрыли/выгрузили плагин | `ctx.effect` закрывает listener и соединения; endpoint исчезает |
| Очень длинный диалог/вложения | ограничение 1 МБ на весь JSON; вложение как файл не передаётся; «весь диалог» может быть неполным из-за DOM-эвристик |
| Обновление DSH | контракт `sessionController`, форма `projections.values.title`, `workspaceRegistry.archivedSessionIds` могут измениться; у плагина не задекларирован `engines.dsh` |

В README ранее были заявлены ручные проверки: 401 без токена и 200 с токеном, handoff с появлением `agent/inbox/spliced` и неизменным числом сессий, работа четырёх режимов чтения, авто-закрытие панели и успешная активация окна (`README.md:70–102`). Эти утверждения полезны как история проверок, но в данном проходе они не дублировались: POST-ручки не вызывались, сырые логи/скриншоты к отчёту не приложены. Их следует считать заявленными, а не перепроверенными.

---

## 8. Фактические наблюдения и воспроизводимый baseline

### 8.1. Что проверено 2026-12-16

- `lsof -nP -iTCP:52723 -sTCP:LISTEN` → `DeepSeek`, IPv4, `127.0.0.1:52723 (LISTEN)`.
- `GET /chatdeepseek-bridge/status` **без токена** → HTTP 401, JSON `error:"unauthorized"`.
- `POST /chatdeepseek-bridge/handoff` **без токена** → HTTP 401; изменения состояния не выполнялись.
- `GET .../status` с токеном из `cordis.patch.yml` → HTTP 200, `ok:true`, `plugin:"dsh-chatdeepseek-bridge"`, `version:"1.2.0"`, `ready:true`.
- Живой статус сессии: `present:true`, `archived:false`, `running:true`, `cwd:"~/Documents"`, title `Мост DeepSeek — Harness: передача запросов`; ID совпадает с `cordis.patch.yml`.
- `OPTIONS .../status` с произвольным `Origin: https://example.invalid` → HTTP 204, `Access-Control-Allow-Origin: *`, разрешены `content-type, x-dsh-bridge-token`.
- `GET`/`POST` без токена с тем же Origin → HTTP 401 и всё равно `Access-Control-Allow-Origin: *`.
- `Secure Preferences` Chrome: расширение `<EXTENSION_ID>` зарегистрировано как unpacked (`location=4`), путь указывает на этот `chrome-extension/`; `from_webstore=false`; активные разрешения: `storage`, хосты `127.0.0.1`/`localhost` и scriptable host `chat.deepseek.com`.
- Версии: DSH `0.3.0-rc.3` (Runtime.getVersion), Chrome `159.0.8154.59`, macOS `27.3`; хост-плагин `1.2.0` и manifest расширения `1.7.0` совпадают с README.

Не выполнялись в этом проходе: `POST /handoff`, `POST /activate`, клики в UI Chrome, изменение настроек, чтение `chrome.storage.local`, проверка фактических разрешений целевой сессии, Windows/Linux-ветки активации.

### 8.2. SHA-256 исходников на момент среза

Это значения до создания данного отчёта; сам `AUDIT_REPORT.md` в baseline не входит. После любого изменения кода хэши надо пересчитать и зафиксировать новый срез.

```text
538c8a2cf5a211a2910734ed874395468973aab953b323ab2635604c30d859de  README.md
5d9b80b7943882ca303118f24a9d338fc37c9b3d0bbd889f305215fdaa62c18d  chrome-extension/background.js
dce7c5b7be6d576ec2ecb6d6a7b5fa8119631623dc8b62f752ca58a5fa7dba70  chrome-extension/config.js
c4b7192ebf3fa6c4b4c4df9bcdc55a55a8db8a94d4fdb6bd6d8219804f8845c5  chrome-extension/content.js
8a43d76d7e56aaa7e9a1eb165c611b1f7cc59384fb0c5ce5d8b38a93c265557d  chrome-extension/manifest.json
cd59a2252401fd934d56d144e826985699f48b1ea423fce503a0dc416186dd37  chrome-extension/options.html
6a49d3a774e8670440f972544b725e6d9457a7bcef7822497893c7a47e4b62fb  chrome-extension/options.js
e502887ea0a199208e74469ee0199158f3260ff42f56d44aaf18661bfaae64e6  dsh-chatdeepseek-bridge/README.md
c6f791b44f2b17c35d3a852b63ee72da6769b0343c87ce65f1ef186e71ef04e5  dsh-chatdeepseek-bridge/cordis.patch.yml
2bdd3606954213c1433daf03e36c47620aa72bb03a1c17852bad1ad67d841a7f  dsh-chatdeepseek-bridge/icon.svg
cc12bc9cdd795679eeecf413b086f5729796f6cb3cd81c16ac0272a649b22f63  dsh-chatdeepseek-bridge/index.js
350b74b83af6b4c0302f0c6a7c952786fb260b89ab9150239aaf5c47b8191fce  dsh-chatdeepseek-bridge/locale/en.json
42225abc85b326419cdff3ab278dc95e09553aff33637577f0b8f5ad72b1d172  dsh-chatdeepseek-bridge/locale/ru.json
b2ee9829c1a717a7e25f1144a3fa4c54d8cee621b81ad912cce1fa1e2abed86c  dsh-chatdeepseek-bridge/package.json
```

---

## 9. Рекомендации

### Приоритет 1 — до любой передачи сборки/доступа третьим лицам

1. **Сменить текущий общий токен** и не включать его значение в отчёты, тикеты, скриншоты или git. Если репозиторий/бэкап уже кому-то доступен, считать секрет раскрытым. Для локального запуска — генерировать новый случайный токен не короче 32 байт; обновлять одновременно `cordis.patch.yml` и настройку расширения.
2. **Зафиксировать threat model**: мост = удалённое управление очередью сессии в пределах прав DSH. Ограничить разрешения целевой сессии или явно принять их; не использовать мост в сессии с неограниченным выполнением инструментов для недоверенного контента.
3. **Ограничить CORS/Origin** отдельным origin расширения и проверять `Host`; не отдавать `*`. `OPTIONS` также не должен быть открыт для произвольного пути/агента без необходимости.

### Приоритет 2 — защита в глубину и надёжность

4. Закрыть Shadow Root и проверять `event.isTrusted` на входных действиях, инициирующих отправку; считать страницу `chat.deepseek.com` недоверенным источником DOM, а не только источником текста.
5. Добавить идемпотентность: генерировать `clientRequestId` в расширении, возвращать его в ответе, хранить короткоживущую карту принятых запросов и не выполнять повтор; в UI после таймаута показывать «доставка неизвестна», а не безопасный повтор.
6. Ужесточить валидацию конфигурации: диапазон порта, целочисленный `maxBodyBytes`, минимальную энтропию/длину токена, корректное завершение `listen` и ошибку старта. Логировать фактическую причину `EADDRINUSE`.
7. Ограничить `endpoint` настроек loopback-origin’ом/портом (или явно предупреждать, что токен уйдёт на введённый адрес).

### Приоритет 3 — сопровождение

8. Обновить `dsh-chatdeepseek-bridge/README.md` (убрать несуществующую обёртку `composePrompt` и URL в тексте) и синхронизировать название сессии в корневом README с живым состоянием.
9. Завести git (или как минимум манифест SHA-256 и процедуру обновления), автотесты для HTTP-контракта и DOM-чтения; проверять `status` по `ready`, а не только по HTTP-коду.
10. При эксплуатации в нескольких пользовательских/командных сценариях добавить аудит успешных handoff (время, request ID, результат, без текста и токена), чтобы расследовать инциденты.

---

## 10. Карта исходников для быстрого чтения

| Файл | Что читать |
| --- | --- |
| `chrome-extension/manifest.json` | разрешения, точки входа, matches |
| `chrome-extension/content.js:173–391` | сообщения service worker, извлечение и режимы текста |
| `chrome-extension/content.js:419–534` | открытие панели, отправка, активация, обработчики |
| `chrome-extension/background.js:8–127` | настройки, HTTP-клиент, IPC |
| `chrome-extension/options.js:17–69` | чтение/сохранение/проверка настроек |
| `dsh-chatdeepseek-bridge/index.js:66–181` | конфиг, loopback/auth, `status` |
| `dsh-chatdeepseek-bridge/index.js:183–233` | `handoff` и вызов `prompt` |
| `dsh-chatdeepseek-bridge/index.js:235–311` | активация, маршруты, сервер |
| `dsh-chatdeepseek-bridge/cordis.patch.yml` | конфигурация и закреплённый `sessionId` |
| `README.md:1–137` | пользовательское описание, заявленные проверки, ограничения |
| `AUDIT_REPORT.md` | этот документ |

Минимальный набор для независимой проверки: исходники выше, SHA-256-срез, живой loopback-ответ `status`, вывод `lsof`, запись в Chrome `Secure Preferences` о загруженном расширении. Для проверки заявленных end-to-end свойств понадобятся отдельно согласованный тестовый `handoff` в тестовую (а не рабочую) сессию и журнал сессии.
