"use strict";
// Text for both the VS Code commands and the diagnostic view. No HTML or server messages.
function copy(lang) {
    const t=(ru,en)=>lang==="ru"?ru:en;
    return {
        auto:t("Проверять каждые 5 минут до закрытия окна VS Code","Check every 5 minutes until this VS Code window closes"),
        localOnly:t("В фоне проверяются только местные аккаунты. Для черновика запусти проверку вручную.","Only local accounts are checked in the background. Check draft connections manually."),
        title:t("Диагностика","Diagnostics"), accounts:t("Аккаунты на этом ПК","Accounts on this PC"),
        devices:t("Другие компьютеры","Other computers"), wizard:t("Настроить окружение","Setup wizard (RU)"),
        here:t("Этот компьютер","This computer"),profile:t("Профиль","Profile"), direct:t("Обычный Codex","Default Codex"),
        details:t("Как исправить","How to fix"),how:t("Подробнее","Details"),active:t("Активен","Active"),
        check:t("Проверить","Check"),again:t("Проверить снова","Check again"), cancel:t("Остановить","Stop checks"),
        all:t("Проверить всё","Check all"),checking:t("Проверяю…","Checking…"),copy:t("Скопировать шаги","Copy steps"),
        copied:t("Шаги скопированы.","Steps copied."),closed:t("Команда недоступна. Открой палитру команд и выполни шаги вручную.","Command unavailable. Open the Command Palette and follow the steps manually."),
        applied:t("Путь Handoff настроен","Handoff path configured"),draft:t("Подключения в черновике","Draft connections"),
        busy:t("Codex выполняет задачу","Codex is working"),scope:t("Проверка запрашивает список чатов и лимиты. Она не отправляет сообщения и не переключает аккаунты.","Checks request the chat list and usage limits. They never send prompts or switch accounts."),
        remote:t("Проверяется один аккаунт на ПК при новом подключении по SSH. При совпадении почты показано имя из твоего списка. В уже открытом чате или окне на том ПК профиль может быть другим.","One account per PC is checked over a new SSH connection. Matching email addresses use your local profile names. Existing chats and editor windows can use a different account."),
        empty:t("Добавь компьютер в мастере настройки.","Add another computer in Setup."),
        location:t("Где выполнять","Where to do this"), fresh:t("Проверено","Checked"),saved:t("Данные переключателя","Switcher cache"),
        help:t("Каждый профиль лучше авторизовать отдельно на каждом компьютере. Если один вход перестал работать, повтори его только там. Удалять чаты и переносить файлы входа не нужно.","Sign in to each profile separately on each computer. If one sign-in stops working, reconnect it there. Keep your chats and avoid copying login files."),
        open:t("Открыть Codex","Open Codex"),auth:t("Войти заново","Sign in again"),profiles:t("Открыть профили","Open profiles"),
        install:t("Открыть расширение Codex","View Codex extension"),limits:t("Показать лимиты","Show limits"),
        reminder:t("После входа вернись сюда и нажми «Проверить снова».","After signing in, come back here and click “Check again”."),
        problems:t("Требуют внимания","Need attention"), ready:t("Проверки пройдены","Checks passed"), checked:t("Успешно","Passed"),
        checkHint:t("Запусти проверку, чтобы подтвердить доступ.","Run a check to verify access."),
        status:t("Проверка аккаунтов и компьютеров","Check accounts and computers"),
        stages:[t("Связь с Codex","Codex reachable"),t("Профиль найден","Profile found"),t("Список чатов","Chat list"),t("Лимиты","Limits")],
        remaining:t("осталось","left"),week:t("Неделя","Weekly"),hours:t("ч","h"),mins:t("мин","min"),window:t("Лимит","Usage"),reset:t("Сброс","Reset"),
        last:t("Последние данные","Last known values"), language:t("Язык диагностики","Diagnostics language"),
        route:t("Проверь на этом компьютере","Check on this computer"),remoteStep:t("Открой VS Code на указанном ПК. Можно подключиться к нему по RDP.","Open VS Code on the indicated PC, using Remote Desktop if needed.")
    };
}
function guide(lang,code,ctx={}) {
    const t=(ru,en)=>lang==="ru"?ru:en;
    const c=copy(lang);
    const retry=t("Вернись в Handoff и повтори проверку этой строки.","Return to Handoff and check this row again.");
    const choose=t("В VS Code нажми Ctrl+Shift+P → Codex: Re-authenticate Profile. Выбери указанный профиль.","In VS Code, press Ctrl+Shift+P → Codex: Re-authenticate Profile. Select the affected profile.");
    const plain=t("Открой панель Codex. Если видишь старый аккаунт, заверши его сеанс и выбери вход через ChatGPT.","Open Codex. If the previous account is still shown, sign out there and choose the ChatGPT sign-in option.");
    const confirm=t("В браузере проверь аккаунт перед подтверждением. Дождись сообщения об успешном входе в VS Code.","Check the account in the browser before confirming. Wait for VS Code to confirm a successful sign-in.");
    const reconnect=t("Если используешь переключатель, выбери профиль после входа и дождись подтверждения смены.","If you use the switcher, select the profile after signing in and wait for confirmation.");
    const account=ctx.local?(ctx.profile?choose:plain):t("В переключателе найди профиль по подсказке о логине. Если переключателя нет, используй вход в панели Codex.","Match the login hint in the profile switcher. If you have no switcher, sign in through the Codex panel.");
    const sign=[account,...(!ctx.local?[choose,plain].map((s,i)=>i?t("Без переключателя. ","Without a switcher. ")+s:t("С переключателем. ","With a switcher. ")+s):[]),confirm,reconnect,retry];
    const reopen=t("Сохрани файлы и дождись завершения задач. Выполни Ctrl+Shift+P → Developer: Reload Window. Открой историю Codex.","Save files and wait for tasks to finish. Run Ctrl+Shift+P → Developer: Reload Window. Open Codex history.");
    const computer=t("Проверь, что нужный ПК включён и не спит. Если пользуешься Tailscale, оба ПК должны быть в сети.","Make sure the other PC is awake. If you use Tailscale, both computers must be online.");
    const ssh=t("В мастере сверь адрес или SSH-псевдоним, имя пользователя Windows и порт. На втором ПК проверь службу OpenSSH Server.","Check the address or SSH alias, Windows user and port in Setup. Check OpenSSH Server on the other PC.");
    const timeout=t("Проверь интернет и доступ Codex к сети через свой прокси, если он используется. Повтори проверку через минуту.","Check internet access and any proxy Codex uses. Retry in a minute.");
    const remote=ctx.local?[]:[c.remoteStep];
    const entry=(title,steps=[],action=null,onPeer=false)=>({title,steps:onPeer?[...remote,...steps]:steps,action});
    const authTitle={
        login:t("Нужно войти в Codex","Sign in to Codex"),
        expired:t("Срок входа истёк","Sign-in expired"),
        revoked:t("Сеанс отозван","Session revoked"),
        mismatch:t("Выполнен вход в другой аккаунт","Signed in to a different account")
    }[code];
    if(authTitle)return entry(authTitle,sign,ctx.local?(ctx.profile?"auth":"open"):null,true);
    switch(code){
        case "ok":return entry(t("Доступ подтверждён","Access verified"));
        case "unchecked":return entry(t("Ещё не проверено","Not checked yet"),[t("Нажми «Проверить». Убедись, что доступны список чатов и лимиты.","Click Check to verify the chat list and limits.")]);
        case "cached":case "stale":return entry(code==="cached"?t("Из кеша","Cached"):t("Данные устарели","Out of date"),[
            t("Звёздочка у процентов переключателя означает, что данные устарели. По ней нельзя судить о состоянии входа.","An asterisk next to the switcher percentage means the values are old. It does not prove that sign-in failed."),retry]);
        case "queued":return entry(t("Смена в очереди","Switch queued"),[t("Дождись завершения текущего запроса. Пока переключатель не подтвердил смену, работает прежний аккаунт.","Wait for the current request to finish. The previous account stays active until the switch is confirmed."),retry]);
        case "switchFailed":case "switchTimeout":return entry(code==="switchTimeout"?t("Смена профиля заняла слишком долго","Profile switch timed out"):t("Профиль не переключился","Profile switch failed"),[
            t("Сначала проверь нужный профиль отдельно. Тайм-аут может возникнуть при восстановлении чата, даже если вход исправен.","Check the requested profile first. A chat can take too long to restore even when sign-in works."),
            t("Если проверка прошла, дождись окончания задач и выбери профиль в переключателе ещё раз. При повторном сбое попробуй из нового пустого чата.","If checks pass, wait for tasks to finish and select the profile again. If it fails again, retry from a new empty chat."),reopen],ctx.local&&ctx.profile?"profiles":null,true);
        case "noCodex":return entry(t("Codex недоступен","Codex unavailable"),[t("Установи или включи расширение Codex от OpenAI в текущем профиле VS Code для Windows x64. Открой его и войди.","Install or enable the OpenAI Codex extension in the current Windows x64 VS Code profile. Open it and sign in."),retry],ctx.local?"install":null,true);
        case "noProfiles":return entry(t("Профиль недоступен","Profile unavailable"),[t("Открой список профилей. Проверь, что профиль добавлен, включён и доступен этому пользователю Windows.","Open the profile list. Make sure a profile exists, is enabled and is accessible to this Windows user."),t("Если ты работаешь без переключателя, укажи обычный Codex в мастере и примени настройки.","If you do not use a switcher, choose direct Codex mode in Setup and apply."),retry],ctx.local?"wizard":null,true);
        case "conflict":case "broken":case "setup":return entry(code==="setup"?t("Общий список ещё не настроен","Shared list not configured"):code==="broken"?t("Файлы Handoff недоступны","Handoff files missing"):t("Изменился путь запуска Codex","Codex launcher path changed"),[
            t("В мастере открой «Компьютеры», сверь список и нажми «Проверить связь».","In Setup, use step 2 to confirm the computer list and start the connection check."),
            t("На шаге «Подключение» проверь текущий путь. Если его можно заменить, выбери «Проверить и применить».","In step 4, review the current path. Choose Verify and apply only if you intend to replace it."),reopen],"wizard");
        case "hostKey":return entry(t("Нужно сверить ключ ПК","Verify the host key"),[t("Приостанови подключение. На самом удалённом ПК сверь отпечаток ключа сервера с сохранённым. Не отключай проверку ключа.","Pause the connection. Compare the saved fingerprint with the server key on the remote PC itself. Keep host key verification enabled."),t("Если ключ заменили намеренно, обнови доверенную запись SSH или обменяйся новыми карточками.","If the key was intentionally replaced, update the trusted SSH entry or exchange new device cards."),retry],"wizard");
        case "wrongHost":return entry(t("Другой ПК или пользователь","Unexpected computer or user"),[ssh,t("Сверь hostname и whoami на удалённом ПК. Исправь запись в мастере, если это твой компьютер.","Compare hostname and whoami on the remote PC. Correct the entry in Setup only if it is your computer."),retry],"wizard");
        case "sshKey":return entry(t("SSH отклонил ключ","SSH key rejected"),[ssh,t("Проверь разрешение на вход с этого ПК. Для защищённого ключа разблокируй его через ssh-agent. Для карточек проверь, что IP не изменился.","Check access from this PC. Unlock a passphrase-protected key in ssh-agent. With device cards, verify the IP has not changed."),retry],"wizard");
        case "noSSH":return entry(t("Нет клиента SSH","SSH client missing"),[t("Открой первый шаг мастера. Установи OpenSSH Client в Windows и дождись окончания установки.","Open the first Setup step and install OpenSSH Client in Windows. Wait for the installation to finish."),retry],"wizard");
        case "dns":case "offline":case "ssh":return entry(code==="dns"?t("Адрес не найден","Address not found"):code==="offline"?t("Компьютер недоступен","Computer unreachable"):t("Нет ответа через SSH","No response over SSH"),[computer,ssh,retry],"wizard");
        case "network":case "denied":case "timeout":return entry(code==="timeout"?t("Нет ответа вовремя","Check timed out"):code==="denied"?t("Сервис отклонил запрос","Request denied"):t("Нет связи с сервисом","Service unreachable"),[
            ...(ctx.local?[]:[computer,ssh]),timeout,t("Эта ошибка сама по себе не требует повторного входа.","This error alone does not require signing in again.")]);
        case "limited":case "exhausted":return entry(code==="limited"?t("Сервис просит подождать","Service asks you to wait"):t("Лимит исчерпан","Usage limit reached"),[t("Открой Codex → Использование и оплата. Проверь оставшийся лимит и время его сброса. Повторный вход не сбрасывает лимиты.","Open Codex → Usage and billing. Review remaining usage and the reset time. Signing in again does not reset usage."),t("Повтори проверку после сброса лимита или позже при временном ограничении.","Retry after the reset, or later if requests are temporarily limited.")],ctx.local?(ctx.profile?"limits":"open"):null,true);
        case "noUsage":return entry(t("Лимиты не предоставлены","Limits unavailable"),[t("Список чатов доступен. Для некоторых способов входа, включая API-ключ, проверка подписки недоступна.","Chat list is accessible. Subscription checks are unavailable with some sign-in methods, including API keys."),t("Проверь способ входа в панели Codex.","Review the sign-in method in Codex.")],ctx.local?"open":null,true);
        case "cancelled":return entry(t("Проверка остановлена","Check stopped"),[retry]);
        default:return entry(({usage:t("Лимиты не подтверждены","Could not verify limits"),catalog:t("Список чатов недоступен","Chat list unavailable"),account:t("Вход не подтверждён","Sign-in unconfirmed")})[code]||t("Проверка не завершена","Check incomplete"),[t("Открой Codex на этом ПК и проверь, доступна ли история. Обнови расширение Codex при необходимости.","Open Codex on this PC and check the history. Update the Codex extension if needed."),timeout,retry],ctx.local?"open":null,true);
    }
}
module.exports={guide,copy};

