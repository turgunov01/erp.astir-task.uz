/** People, settings and notifications, including the notification letters. */
export default {
  notifications: {
    deadline: 'срок {date}',
    taskAssigned: 'Вам назначена задача: {title}',
    projectAssigned: 'Вас добавили в проект: {name}',
    commentMention: 'Вас упомянули в обсуждении',
    renderFailed: 'Рендер упал: {code}',
    versionApproved: 'Версия согласована: {label}',
    changesRequested: 'Запрошены правки: {label}',
    versionRejected: 'Версия отклонена: {label}',
    revisionCreated: 'Новая правка: {title}',
    revisionAssigned: 'Вам назначена правка: {title}',
    revisionRound: '{code} · раунд {round}',
    versionSubmitted: 'На согласование: {label}',
    overdueEdited: 'Правка просроченной задачи: {title}',
    overdueEditedBody: 'просрочка {days} дн · {change}',
    overdueReason: 'причина: {reason}'
  },
  /** The email copy of a notification. */
  email: {
    greeting: 'Здравствуйте.',
    greetingNamed: '{name}, здравствуйте.',
    open: 'Открыть',
    openTask: 'Открыть задачу',
    openProject: 'Открыть проект',
    unsubscribeText: 'Такие письма можно отключить в профиле: {link}',
    unsubscribeLink: 'отключить такие письма в профиле'
  },
  settings: {
    workDayEndBeforeStart: 'Конец рабочего дня должен быть позже начала',
    openFromAfterStart: 'Система должна открываться не позже начала рабочего дня',
    openUntilBeforeEnd: 'Система должна закрываться не раньше конца рабочего дня',
    pickWorkday: 'Выберите хотя бы один рабочий день',
    noEmail: 'У текущей учётной записи нет почты',
    mailTestSubject: '{studio} — проверка почты',
    mailTestBody: 'Если вы читаете это письмо, отправка почты из {studio} настроена верно.',
    mailTestSent: 'Письмо отправлено на {email}',
    mailTestLogged: 'SMTP не настроен — письмо записано в лог сервера, а не отправлено',
    templateNeedsStage: 'Нужен хотя бы один этап',
    selfLockout: 'Нельзя лишить собственную роль доступа к настройкам и управлению правами',
    beyondOwnRole: 'Нельзя выдать права, которых нет у вашей роли: {permissions}',
    beyondRoleCeiling: 'Этой роли нельзя выдать: {permissions}',
    unknownPermissions: 'Неизвестные права: {permissions}',
    roleNameTaken: 'Роль «{name}» уже существует',
    customRoleOwnerBase: 'Свою роль нельзя построить на роли владельца',
    customRoleBaseOutranks: 'Нельзя создать или назначить роль на основе роли выше вашей',
    customRoleBeyondYours: 'Нельзя назначить роль с правами, которых нет у вас: {permissions}',
    customRoleOwnInUse: 'Нельзя удалить роль, которая назначена вам самим',
    noEmailForType: 'Для этого типа уведомлений письма не отправляются'
  },
  employees: {
    emailTaken: 'Пользователь с почтой {email} уже существует',
    cannotDeleteSelf: 'Нельзя удалить собственную учётную запись',
    ownLoginHere: 'Почту и пароль собственной учётной записи здесь не меняют — пароль меняется в профиле',
    loginOutranked: 'Менять почту и пароль можно только тем, кто не выше вас по роли'
  },
  departments: {
    hasEmployees: 'В отделе ещё есть сотрудники: {count}. Сначала переведите их в другой отдел.'
  },
  timesheets: {
    noEmployee: 'Ваша учётная запись не привязана к сотруднику, поэтому часы записать нельзя',
    ownOnly: 'Менять можно только свои записи табеля'
  },
  attendance: {
    dayNotYet: 'Этот день ещё не наступил',
    futureDayCorrection: 'Нельзя исправить день, который ещё не наступил',
    checkInRequired: 'Укажите время прихода — без него время ухода ничего не значит',
    checkOutAfterCheckIn: 'Уход должен быть позже прихода',
    notCorrected: 'Этот день не исправлялся вручную',
    correctionReason: 'Опишите причину исправления',
    staffOnly: 'Отметка прихода доступна только сотрудникам студии',
    ownPosition: 'Администрация',
    correctedByAdmin: 'Этот день уже исправил администратор — отмечаться не нужно',
    checkInFirst: 'Сначала отметьте приход — нажмите «Начать смену»',
    checkOutByAdmin: 'Этот день исправил администратор — время ухода внесёт он',
    shiftEnded: 'Смена уже закончена — пауза больше не нужна',
    shiftNotStarted: 'Смена ещё не началась — начать работу можно с {start}',
    shiftOver: 'Смена на сегодня закончилась в {end} — следующая начнётся по графику',
    shiftDayOff: 'Сегодня выходной по графику — смену начать нельзя',
    pinFormat: 'PIN-код — 4 цифры',
    pinRequired: 'Сначала задайте PIN-код — без него экран не заблокировать',
    pinChangeNeedsPassword: 'Чтобы сменить PIN-код, введите пароль от учётной записи',
    pinWrong: 'Неверный PIN-код',
    pinBlocked: 'Слишком много неверных PIN-кодов. Разблокируйте паролем от учётной записи',
    passwordWrong: 'Неверный пароль',
    unlockBlocked: 'Слишком много неверных попыток. Подождите 15 минут',
    penaltyRateMissing: 'Ставка штрафа за опоздание не задана. Укажите её в Настройках → Рабочий график.',
    /** Reason written into the payroll entry a lateness run creates. */
    penaltyReason: 'Опоздание на {minutes} мин: приход {arrival} при начале в {start}',
    penaltyMarked: '(посещаемость)',
    penaltyUnmarked: '(без отметки «Начать смену» — по первой активности)'
  },
  equipment: {
    employeeMissing: 'Такого сотрудника нет',
    parentMissing: 'Такой рабочей станции нет',
    parentSelf: 'Техника не может входить сама в себя',
    parentNested: 'Комплектующие входят только в технику верхнего уровня: часть не может содержать части',
    inventoryTaken: 'Инвентарный номер уже занят'
  },
  rating: {
    csv: {
      rank: 'Место',
      name: 'Сотрудник',
      position: 'Должность',
      score: 'Баллы',
      accepted: 'Принято задач',
      onTime: 'В срок',
      uploads: 'Загрузок',
      daysPresent: 'Дней на работе',
      lateCount: 'Опозданий',
      workedHours: 'Часов'
    }
  },
  chat: {
    formerColleague: 'Бывший сотрудник',
    unknownPeople: 'Среди выбранных есть люди, которым нельзя написать',
    notYourself: 'Нельзя начать чат с самим собой — для заметок есть «Сохранённые»',
    directLeave: 'Из личного чата не выходят — его можно убрать в архив',
    ownerStays: 'Владельца чата нельзя исключить или понизить',
    channelReadOnly: 'В канале пишут только его администраторы',
    empty: 'Сообщение пустое',
    replyMissing: 'Сообщения, на которое вы отвечаете, нет в этом чате'
  }
}
