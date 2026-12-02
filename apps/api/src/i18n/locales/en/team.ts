import type { Messages } from '../../types'
import type ru from '../ru/team'

export default {
  notifications: {
    deadline: 'due {date}',
    taskAssigned: 'You have a new task: {title}',
    projectAssigned: 'You were added to the project: {name}',
    commentMention: 'You were mentioned in a discussion',
    renderFailed: 'Render failed: {code}',
    versionApproved: 'Version approved: {label}',
    changesRequested: 'Changes requested: {label}',
    versionRejected: 'Version rejected: {label}',
    revisionCreated: 'New revision: {title}',
    revisionAssigned: 'A revision was assigned to you: {title}',
    revisionRound: '{code} · round {round}',
    versionSubmitted: 'For review: {label}',
    overdueEdited: 'Overdue task edited: {title}',
    overdueEditedBody: '{days} d late · {change}',
    overdueReason: 'reason: {reason}'
  },
  email: {
    greeting: 'Hello.',
    greetingNamed: 'Hello, {name}.',
    open: 'Open',
    openTask: 'Open the task',
    openProject: 'Open the project',
    unsubscribeText: 'You can turn these emails off in your profile: {link}',
    unsubscribeLink: 'turn these emails off in your profile'
  },
  settings: {
    workDayEndBeforeStart: 'The working day must end after it starts',
    openFromAfterStart: 'Work must open no later than the working day starts',
    openUntilBeforeEnd: 'Work must close no earlier than the working day ends',
    pickWorkday: 'Choose at least one working day',
    noEmail: 'The current account has no email address',
    mailTestSubject: '{studio} — mail test',
    mailTestBody: 'If you are reading this, email from {studio} is set up correctly.',
    mailTestSent: 'Email sent to {email}',
    mailTestLogged: 'SMTP is not configured — the email was written to the server log instead of being sent',
    templateNeedsStage: 'At least one stage is required',
    selfLockout: 'You cannot take settings and permission management away from your own role',
    beyondOwnRole: 'You cannot grant permissions your own role does not have: {permissions}',
    beyondRoleCeiling: 'This role cannot be granted: {permissions}',
    unknownPermissions: 'Unknown permissions: {permissions}',
    roleNameTaken: 'A role named "{name}" already exists',
    customRoleOwnerBase: 'A custom role cannot be based on the owner role',
    customRoleBaseOutranks: 'You cannot create or assign a role based on a role above yours',
    customRoleBeyondYours: 'You cannot assign a role with permissions you do not have: {permissions}',
    customRoleOwnInUse: 'You cannot delete the role assigned to yourself',
    noEmailForType: 'No emails are sent for this type of notification'
  },
  employees: {
    emailTaken: 'A user with the email {email} already exists',
    cannotDeleteSelf: 'You cannot delete your own account',
    ownLoginHere: 'The email and password of your own account are not changed here — change your password in the profile',
    loginOutranked: 'You can change the email and password only of people who do not outrank you'
  },
  departments: {
    hasEmployees: 'The department still has employees: {count}. Move them to another department first.'
  },
  timesheets: {
    noEmployee: 'Your account is not linked to an employee, so hours cannot be logged',
    ownOnly: 'You can only change your own timesheet entries'
  },
  attendance: {
    dayNotYet: 'This day has not come yet',
    futureDayCorrection: 'A day that has not come yet cannot be corrected',
    checkInRequired: 'Give the arrival time — without it the departure time means nothing',
    checkOutAfterCheckIn: 'Departure must be later than arrival',
    notCorrected: 'This day has not been corrected manually',
    correctionReason: 'Describe the reason for the correction',
    staffOnly: 'Marking arrival is only available to studio employees',
    ownPosition: 'Administration',
    correctedByAdmin: 'An administrator has already corrected this day — no need to mark it',
    checkInFirst: 'Mark your arrival first — press “Start shift”',
    checkOutByAdmin: 'An administrator corrected this day — they will enter the departure time',
    shiftEnded: 'Your shift has already ended — no pause needed',
    shiftNotStarted: 'Your shift has not started yet — work opens at {start}',
    shiftOver: 'Today’s shift ended at {end} — the next one opens on schedule',
    shiftDayOff: 'Today is a day off by schedule — a shift cannot start',
    pinFormat: 'The PIN is 4 digits',
    pinRequired: 'Set a PIN first — the screen cannot be locked without one',
    pinChangeNeedsPassword: 'Enter your account password to change the PIN',
    pinWrong: 'Wrong PIN',
    pinBlocked: 'Too many wrong PINs. Unlock with your account password',
    passwordWrong: 'Wrong password',
    unlockBlocked: 'Too many wrong attempts. Wait 15 minutes',
    penaltyRateMissing: 'The lateness penalty rate is not set. Set it in Settings → Work schedule.',
    penaltyReason: 'Late by {minutes} min: arrived {arrival}, work starts at {start}',
    penaltyMarked: '(attendance)',
    penaltyUnmarked: '(no “Start shift” mark — by first activity)'
  },
  equipment: {
    employeeMissing: 'No such employee',
    parentMissing: 'No such workstation',
    parentSelf: 'A piece of equipment cannot be part of itself',
    parentNested: 'Parts go only into top-level equipment: a part cannot hold parts',
    inventoryTaken: 'This inventory number is already taken'
  },
  rating: {
    csv: {
      rank: 'Rank',
      name: 'Employee',
      position: 'Position',
      score: 'Score',
      accepted: 'Tasks accepted',
      onTime: 'On time',
      uploads: 'Uploads',
      daysPresent: 'Days present',
      lateCount: 'Late arrivals',
      workedHours: 'Hours'
    }
  },
  chat: {
    formerColleague: 'Former colleague',
    unknownPeople: 'Some of the people chosen cannot be written to',
    notYourself: 'You cannot start a chat with yourself; use Saved for notes',
    directLeave: 'A direct chat cannot be left; archive it instead',
    ownerStays: 'The chat owner cannot be removed or demoted',
    channelReadOnly: 'Only the channel\'s admins can post in it',
    empty: 'The message is empty',
    replyMissing: 'The message you are replying to is not in this chat'
  }
} satisfies Messages<typeof ru>
