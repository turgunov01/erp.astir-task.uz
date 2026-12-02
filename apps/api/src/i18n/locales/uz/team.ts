import type { Messages } from '../../types'
import type ru from '../ru/team'

export default {
  notifications: {
    deadline: 'muddat {date}',
    taskAssigned: 'Sizga vazifa biriktirildi: {title}',
    projectAssigned: 'Siz loyihaga qo‘shildingiz: {name}',
    commentMention: 'Sizni muhokamada eslatishdi',
    renderFailed: 'Render xato bilan tugadi: {code}',
    versionApproved: 'Versiya kelishildi: {label}',
    changesRequested: 'Tuzatishlar so‘raldi: {label}',
    versionRejected: 'Versiya rad etildi: {label}',
    revisionCreated: 'Yangi tuzatish: {title}',
    revisionAssigned: 'Sizga tuzatish biriktirildi: {title}',
    revisionRound: '{code} · {round}-raund',
    versionSubmitted: 'Kelishuvga: {label}',
    overdueEdited: 'Muddati o‘tgan vazifa tahrirlandi: {title}',
    overdueEditedBody: '{days} kun kechikish · {change}',
    overdueReason: 'sabab: {reason}'
  },
  email: {
    greeting: 'Assalomu alaykum.',
    greetingNamed: 'Assalomu alaykum, {name}.',
    open: 'Ochish',
    openTask: 'Vazifani ochish',
    openProject: 'Loyihani ochish',
    unsubscribeText: 'Bunday xatlarni profilda o‘chirib qo‘yish mumkin: {link}',
    unsubscribeLink: 'bunday xatlarni profilda o‘chirish'
  },
  settings: {
    workDayEndBeforeStart: 'Ish kunining oxiri boshlanishidan keyin bo‘lishi kerak',
    openFromAfterStart: 'Tizim ish kuni boshlanishidan kechiktirmay ochilishi kerak',
    openUntilBeforeEnd: 'Tizim ish kuni tugashidan oldin yopilmasligi kerak',
    pickWorkday: 'Kamida bitta ish kunini tanlang',
    noEmail: 'Joriy hisobda pochta yo‘q',
    mailTestSubject: '{studio} — pochtani tekshirish',
    mailTestBody: 'Agar siz bu xatni o‘qiyotgan bo‘lsangiz, {studio} dan pochta yuborish to‘g‘ri sozlangan.',
    mailTestSent: 'Xat {email} manziliga yuborildi',
    mailTestLogged: 'SMTP sozlanmagan — xat yuborilmadi, server jurnaliga yozildi',
    templateNeedsStage: 'Kamida bitta bosqich kerak',
    selfLockout: 'O‘z rolingizni sozlamalar va huquqlarni boshqarishdan mahrum qilib bo‘lmaydi',
    beyondOwnRole: 'Rolingizda yo‘q huquqlarni berib bo‘lmaydi: {permissions}',
    beyondRoleCeiling: 'Bu rolga quyidagilarni berib bo‘lmaydi: {permissions}',
    unknownPermissions: 'Noma’lum huquqlar: {permissions}',
    roleNameTaken: '«{name}» nomli rol allaqachon mavjud',
    customRoleOwnerBase: 'Maxsus rolni egasi roli asosida yaratib bo‘lmaydi',
    customRoleBaseOutranks: 'Sizdan yuqori rol asosidagi rolni yaratib yoki tayinlab bo‘lmaydi',
    customRoleBeyondYours: 'Sizda yo‘q huquqlarga ega rolni tayinlab bo‘lmaydi: {permissions}',
    customRoleOwnInUse: 'O‘zingizga tayinlangan rolni o‘chirib bo‘lmaydi',
    noEmailForType: 'Bu turdagi bildirishnomalar uchun xat yuborilmaydi'
  },
  employees: {
    emailTaken: '{email} pochtali foydalanuvchi allaqachon mavjud',
    cannotDeleteSelf: 'O‘z hisobingizni o‘chirib bo‘lmaydi',
    ownLoginHere: 'O‘z hisobingizning pochtasi va paroli bu yerda o‘zgartirilmaydi — parol profilda o‘zgartiriladi',
    loginOutranked: 'Pochta va parolni faqat sizdan yuqori rolda bo‘lmaganlar uchun o‘zgartirish mumkin'
  },
  departments: {
    hasEmployees: 'Bo‘limda hali xodimlar bor: {count}. Avval ularni boshqa bo‘limga o‘tkazing.'
  },
  timesheets: {
    noEmployee: 'Hisobingiz xodimga bog‘lanmagan, shuning uchun soatlarni yozib bo‘lmaydi',
    ownOnly: 'Faqat o‘z tabel yozuvlaringizni o‘zgartirish mumkin'
  },
  attendance: {
    dayNotYet: 'Bu kun hali kelmagan',
    futureDayCorrection: 'Hali kelmagan kunni tuzatib bo‘lmaydi',
    checkInRequired: 'Kelish vaqtini ko‘rsating — usiz ketish vaqti hech narsani anglatmaydi',
    checkOutAfterCheckIn: 'Ketish vaqti kelishdan keyin bo‘lishi kerak',
    notCorrected: 'Bu kun qo‘lda tuzatilmagan',
    correctionReason: 'Tuzatish sababini yozing',
    staffOnly: 'Kelishni belgilash faqat studiya xodimlari uchun',
    ownPosition: 'Ma’muriyat',
    correctedByAdmin: 'Bu kunni administrator allaqachon tuzatgan — belgilash shart emas',
    checkInFirst: 'Avval kelishingizni belgilang — «Smenani boshlash» tugmasini bosing',
    checkOutByAdmin: 'Bu kunni administrator tuzatgan — ketish vaqtini u kiritadi',
    shiftEnded: 'Smena allaqachon tugagan — pauza kerak emas',
    shiftNotStarted: 'Smena hali boshlanmagan — ishni {start} dan boshlash mumkin',
    shiftOver: 'Bugungi smena {end} da tugadi — keyingisi jadval bo‘yicha ochiladi',
    shiftDayOff: 'Bugun jadval bo‘yicha dam olish kuni — smenani boshlab bo‘lmaydi',
    pinFormat: 'PIN-kod 4 ta raqamdan iborat',
    pinRequired: 'Avval PIN-kod o‘rnating — usiz ekranni qulflab bo‘lmaydi',
    pinChangeNeedsPassword: 'PIN-kodni almashtirish uchun hisob parolini kiriting',
    pinWrong: 'PIN-kod noto‘g‘ri',
    pinBlocked: 'Noto‘g‘ri PIN-kod juda ko‘p kiritildi. Hisob paroli bilan oching',
    passwordWrong: 'Parol noto‘g‘ri',
    unlockBlocked: 'Noto‘g‘ri urinishlar juda ko‘p. 15 daqiqa kuting',
    penaltyRateMissing: 'Kechikish jarimasi stavkasi belgilanmagan. Uni Sozlamalar → Ish jadvali bo‘limida ko‘rsating.',
    penaltyReason: '{minutes} daqiqa kechikish: ish {start} da boshlanganda {arrival} da kelgan',
    penaltyMarked: '(davomat)',
    penaltyUnmarked: '(«Smenani boshlash» belgisiz — birinchi faollik bo‘yicha)'
  },
  equipment: {
    employeeMissing: 'Bunday xodim yo‘q',
    parentMissing: 'Bunday ish stansiyasi yo‘q',
    parentSelf: 'Texnika o‘zining ichida bo‘lolmaydi',
    parentNested: 'Butlovchi faqat yuqori darajadagi texnikaga kiradi: qism qismlarni o‘z ichiga ololmaydi',
    inventoryTaken: 'Inventar raqami band'
  },
  rating: {
    csv: {
      rank: 'O‘rin',
      name: 'Xodim',
      position: 'Lavozim',
      score: 'Ball',
      accepted: 'Qabul qilingan vazifalar',
      onTime: 'Muddatida',
      uploads: 'Yuklashlar',
      daysPresent: 'Ishdagi kunlar',
      lateCount: 'Kechikishlar',
      workedHours: 'Soat'
    }
  },
  chat: {
    formerColleague: 'Sobiq xodim',
    unknownPeople: 'Tanlanganlar orasida yozib bo‘lmaydigan odamlar bor',
    notYourself: 'O‘zingiz bilan chat ochib bo‘lmaydi — eslatmalar uchun «Saqlanganlar» bor',
    directLeave: 'Shaxsiy chatdan chiqilmaydi — uni arxivga olish mumkin',
    ownerStays: 'Chat egasini chiqarib yoki pasaytirib bo‘lmaydi',
    channelReadOnly: 'Kanalda faqat uning administratorlari yozadi',
    empty: 'Xabar bo‘sh',
    replyMissing: 'Siz javob berayotgan xabar bu chatda yo‘q'
  }
} satisfies Messages<typeof ru>
