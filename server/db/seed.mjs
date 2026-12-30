import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DEFAULT_DB_PATH, openDatabase } from './connection.mjs';
import { runMigrationsUp } from './migrate.mjs';
import { hashPassword } from '../services/authService.mjs';
import { addDaysLocal, istLocalToUtcIso, nowUtcIso, toIstDateString } from '../utils/timezone.mjs';

/**
 * Exact permission matrix aligned with Blueprint page 9.
 * Dash in blueprint = no permission row.
 */
export const SYSTEM_ROLE_DEFINITIONS = [
  {
    name: 'super_admin',
    displayName: 'Super Admin',
    description: 'Full control over roles, integration settings, policy, approvals, publishing, and audit review.',
    isProtected: true,
    permissions: [
      'overview:read',
      'admissions:read', 'admissions:create', 'admissions:edit', 'admissions:archive', 'admissions:approve', 'admissions:export',
      'members:read', 'members:create', 'members:edit', 'members:archive', 'members:approve', 'members:export',
      'programmes:read', 'programmes:create', 'programmes:edit', 'programmes:archive', 'programmes:approve',
      'calendar:read', 'calendar:create', 'calendar:edit', 'calendar:archive', 'calendar:approve',
      'checkin:read', 'checkin:create', 'checkin:edit', 'checkin:approve',
      'finance:read', 'finance:create', 'finance:edit', 'finance:approve', 'finance:export',
      'communications:read', 'communications:create', 'communications:edit', 'communications:approve',
      'documents:read', 'documents:create', 'documents:edit', 'documents:archive', 'documents:approve',
      'reports:read', 'reports:export',
      'settings:read', 'settings:create', 'settings:edit', 'settings:configure', 'settings:approve',
    ].map((p) => { const [module, action] = p.split(':'); return { module, action, scope: 'all' }; }),
  },
  {
    name: 'admin',
    displayName: 'Admin',
    description: 'Daily admissions, members, schedules, assignments, exceptions, and approved operations. Cannot edit roles or view secrets.',
    isProtected: false,
    permissions: [
      'overview:read',
      'admissions:read', 'admissions:create', 'admissions:edit', 'admissions:archive', 'admissions:approve',
      'members:read', 'members:create', 'members:edit', 'members:approve',
      'programmes:read', 'programmes:create', 'programmes:edit',
      'calendar:read', 'calendar:create', 'calendar:edit', 'calendar:approve',
      'checkin:read', 'checkin:create', 'checkin:edit', 'checkin:approve',
      'finance:read',
      'communications:read', 'communications:create', 'communications:edit',
      'documents:read', 'documents:create', 'documents:edit',
      'reports:read', 'reports:export',
      'settings:read', // team list & provider health only (secrets always masked)
    ].map((p) => { const [module, action] = p.split(':'); return { module, action, scope: 'all' }; }),
  },
  {
    name: 'reception',
    displayName: 'Reception',
    description: 'Member registration, QR check-in, schedule view, and minimal payment status.',
    isProtected: false,
    permissions: [
      { module: 'overview', action: 'read', scope: 'all' },
      { module: 'admissions', action: 'read', scope: 'all' },
      { module: 'admissions', action: 'create', scope: 'all' },
      { module: 'members', action: 'read', scope: 'all' },
      { module: 'members', action: 'create', scope: 'all' },
      { module: 'programmes', action: 'read', scope: 'all' },
      { module: 'calendar', action: 'read', scope: 'all' },
      { module: 'checkin', action: 'read', scope: 'all' },
      { module: 'checkin', action: 'create', scope: 'all' },
      { module: 'finance', action: 'read', scope: 'own' }, // minimal payment status only
    ],
  },
  {
    name: 'trainer',
    displayName: 'Trainer',
    description: 'Assigned rosters, assigned sessions, and attendance marking only. No finance or other batches.',
    isProtected: false,
    permissions: [
      { module: 'overview', action: 'read', scope: 'assigned' },
      { module: 'members', action: 'read', scope: 'assigned' },
      { module: 'calendar', action: 'read', scope: 'assigned' },
      { module: 'checkin', action: 'read', scope: 'assigned' },
      { module: 'checkin', action: 'create', scope: 'assigned' },
      { module: 'reports', action: 'read', scope: 'assigned' },
    ],
  },
  {
    name: 'finance',
    displayName: 'Finance',
    description: 'Payer records, charges, manual receipts, reversal requests, and financial reports.',
    isProtected: false,
    permissions: [
      { module: 'overview', action: 'read', scope: 'all' },
      { module: 'members', action: 'read', scope: 'all' },
      { module: 'programmes', action: 'read', scope: 'all' },
      { module: 'finance', action: 'read', scope: 'all' },
      { module: 'finance', action: 'create', scope: 'all' },
      { module: 'reports', action: 'read', scope: 'all' },
      { module: 'reports', action: 'export', scope: 'all' },
    ],
  },
  {
    name: 'content',
    displayName: 'Content',
    description: 'Draft published programme descriptions and knowledge base documents without member data.',
    isProtected: false,
    permissions: [
      { module: 'overview', action: 'read', scope: 'all' },
      { module: 'programmes', action: 'read', scope: 'all' },
      { module: 'programmes', action: 'edit', scope: 'all' },
      { module: 'documents', action: 'read', scope: 'all' },
      { module: 'documents', action: 'create', scope: 'all' },
      { module: 'documents', action: 'edit', scope: 'all' },
    ],
  },
];

export const REAL_PROGRAMMES = [
  {
    id: 'little-waves',
    sourceCode: 'A',
    shortTitle: 'Little Waves',
    title: "A. LITTLE WAVES — Children's Swimming",
    subtitleTagline: 'Big Beginnings Start with Little Strokes.',
    discoverySummary: 'Children within the age groups confirmed by SWIMORA.',
    description: [
      "A child's first experiences in the water can be exciting, memorable and full of discovery. Our children's swimming programme is intended to help young learners become familiar with the aquatic environment and gradually develop foundational swimming skills.",
      "With age-appropriate instruction and guided practice, children can work towards greater comfort, coordination and confidence in the water. Learning goals and progression will be suited to each child's starting point.",
    ],
    learningFocus: [
      'Water familiarisation and confidence.',
      'Basic floating, movement and breath-control skills, as appropriate to the learner.',
      'Foundational swimming techniques.',
      'Coordination and guided skill development.',
      "Progression at a pace suited to the child's ability.",
    ],
    audienceLabel: 'Children within the age groups confirmed by SWIMORA.',
    levelLabel: 'Beginner / Foundation',
    requiresCoachAssessment: 0,
    enquiryProgrammeId: 'little-waves',
    pillarId: 'learn',
    imageUrl: '/images/kids-lesson.jpg',
    imageAlt: "Children's swimming lesson with instructor (illustrative photograph)",
    sortOrder: 1,
  },
  {
    id: 'the-first-stroke',
    sourceCode: 'B',
    shortTitle: 'The First Stroke',
    title: 'B. THE FIRST STROKE — Adult Swimming',
    subtitleTagline: "It's Never Too Late to Begin.",
    discoverySummary: 'Adults who are beginners, returning swimmers or learners looking to improve.',
    description: [
      'Whether swimming is something you have always wanted to learn or a skill you are ready to return to, you deserve a comfortable place to begin.',
      'The adult swimming programme welcomes learners who are new to swimming as well as those who want to strengthen their existing skills. Learning can begin with water familiarisation and progress towards foundational techniques and greater swimming confidence.',
    ],
    learningFocus: [
      'Water familiarisation and confidence-building.',
      'Foundational swimming skills.',
      'Breathing, coordination and movement.',
      'Stroke development and technique refinement.',
      "Guided practice suited to the learner's ability.",
    ],
    audienceLabel: 'Adults who are beginners, returning swimmers or learners looking to improve.',
    levelLabel: 'Beginner / Returning',
    requiresCoachAssessment: 0,
    enquiryProgrammeId: 'the-first-stroke',
    pillarId: 'learn',
    imageUrl: '/images/swimmer-freestyle.jpg',
    imageAlt: 'Adult swimmer performing freestyle stroke (illustrative photograph)',
    sortOrder: 2,
  },
  {
    id: 'aqua-fitness',
    sourceCode: 'C',
    shortTitle: 'Aqua Zumba & Aquatic Fitness',
    title: 'C. AQUA ZUMBA & AQUATIC FITNESS',
    subtitleTagline: 'Feel the Beat. Move with the Water.',
    discoverySummary: 'Group fitness and water-based movement sessions.',
    description: [
      'Take your fitness routine in a refreshing direction. Aqua Zumba brings music, movement and the energy of a group fitness session into the pool. Aquatic fitness offers an enjoyable way to get moving while experiencing the unique feel of exercising in water.',
      "SWIMORA's founders bring experience in aquatic fitness and were pioneers in introducing Aqua Zumba to the city. This passion continues in the vision to make water-based fitness more accessible and engaging.",
    ],
    learningFocus: [
      'Aqua Zumba sessions.',
      'Instructor-led aquatic movement and fitness.',
      'Group-based fitness experiences in water.',
      'Special sessions or programmes announced by SWIMORA.',
    ],
    audienceLabel: 'People interested in group fitness and water-based movement. Please enquire about suitability, session format and availability.',
    levelLabel: 'All Fitness Levels',
    requiresCoachAssessment: 0,
    enquiryProgrammeId: 'aquatic-fitness',
    pillarId: 'move',
    imageUrl: '/images/aqua-fitness.jpg',
    imageAlt: 'Group aquatic fitness class (illustrative photograph)',
    sortOrder: 3,
  },
  {
    id: 'beyond-the-basics',
    sourceCode: 'D',
    shortTitle: 'Beyond the Basics',
    title: 'D. BEYOND THE BASICS — Advanced & Competitive Swimming',
    subtitleTagline: 'Train with Purpose. Aim Higher.',
    discoverySummary: 'Intermediate and advanced swimmers, subject to coach assessment.',
    description: [
      'For swimmers who have developed foundational skills and want to take their swimming further, advanced coaching can focus on technique, efficiency, endurance and performance development.',
      'The programme is intended for swimmers with prior swimming ability. The appropriate training pathway, entry level and session structure should be discussed with the coaching team.',
    ],
    learningFocus: [
      'Stroke refinement and swimming technique.',
      'Efficiency, coordination and pacing.',
      'Endurance and conditioning in the water.',
      'Preparation towards personal performance goals.',
      'Guidance for swimmers interested in competitive development.',
    ],
    audienceLabel: 'Intermediate and advanced swimmers, subject to coach assessment and programme availability.',
    levelLabel: 'Intermediate / Advanced',
    requiresCoachAssessment: 1,
    enquiryProgrammeId: 'beyond-the-basics',
    pillarId: 'train',
    imageUrl: '/images/competitive-dive.jpg',
    imageAlt: 'Competitive swimmer dive start (illustrative photograph)',
    sortOrder: 4,
  },
  {
    id: 'swim-together',
    sourceCode: 'E',
    shortTitle: 'Swim Together',
    title: "E. SWIM TOGETHER — Couples' Sessions",
    subtitleTagline: 'A Shared Experience, One Stroke at a Time.',
    discoverySummary: 'Partners looking to learn or practise swimming together.',
    description: [
      "Learning and staying active can be even more enjoyable when shared. Couples' sessions can be arranged for partners who would like to learn together, practise together or make swimming part of a shared routine.",
      "Sessions are subject to availability and may be planned according to the participants' swimming abilities and goals.",
    ],
    learningFocus: [],
    audienceLabel: 'Partners looking to learn or practise swimming together.',
    levelLabel: 'All Levels',
    requiresCoachAssessment: 0,
    enquiryProgrammeId: 'swim-together',
    pillarId: 'connect',
    imageUrl: '/images/facility-lap-pool.jpg',
    imageAlt: 'Indoor swimming pool lanes (illustrative photograph)',
    sortOrder: 5,
  },
  {
    id: 'family-splash',
    sourceCode: 'F',
    shortTitle: 'Family Splash',
    title: 'F. FAMILY SPLASH — Family Swimming',
    subtitleTagline: 'Make Time for a Little More Togetherness.',
    discoverySummary: 'Family-oriented swimming options arranged around participating members.',
    description: [
      'The pool can be a place to share time, learn new skills and enjoy being active together. SWIMORA aims to offer family-oriented swimming options that can be arranged around the needs of participating family members.',
      'Please enquire about suitable sessions, supervision requirements, age eligibility and availability.',
    ],
    learningFocus: [],
    audienceLabel: 'Family-oriented swimming options arranged around participating members.',
    levelLabel: 'Family / Mixed Levels',
    requiresCoachAssessment: 0,
    enquiryProgrammeId: 'family-splash',
    pillarId: 'connect',
    imageUrl: '/images/hero-pool.jpg',
    imageAlt: 'Swimming pool space (illustrative photograph)',
    sortOrder: 6,
  },
  {
    id: 'recreational-swimming',
    sourceCode: 'G',
    shortTitle: 'Recreational Swimming',
    title: 'G. RECREATIONAL SWIMMING',
    subtitleTagline: 'Sometimes, the Best Plan Is Simply to Swim.',
    discoverySummary: 'Enjoy the water, take a break from routine and swim.',
    description: [
      'Not every visit to the pool needs a lesson or a training goal. Recreational swimming offers people an opportunity to enjoy the water, take a break from routine and make time for an activity they love.',
      'Ask our team about recreational swimming access, available time slots, entry arrangements and applicable rules.',
    ],
    learningFocus: [],
    audienceLabel: 'Swimmers looking for recreational pool access.',
    levelLabel: 'Open Swim',
    requiresCoachAssessment: 0,
    enquiryProgrammeId: 'recreational-swimming',
    pillarId: 'unwind',
    imageUrl: '/images/evening-pool.jpg',
    imageAlt: 'Evening swimming pool (illustrative photograph)',
    sortOrder: 7,
  },
];

export const DEFAULT_WHATSAPP_TEMPLATES = [
  {
    templateKey: 'welcome',
    displayName: 'Welcome & Pass Ready',
    bodyTemplate: 'Welcome to Swimora, {{memberName}}! Your {{planName}} membership is active until {{expiryDate}}. Please present your individual QR pass at reception.',
    variables: ['memberName', 'planName', 'expiryDate'],
  },
  {
    templateKey: 'payment_confirmed',
    displayName: 'Payment Confirmed',
    bodyTemplate: 'Hi {{memberName}}, Swimora has received your payment of {{amount}} for {{planName}}. Thank you!',
    variables: ['memberName', 'planName', 'amount'],
  },
  {
    templateKey: 'payment_pending',
    displayName: 'Payment Pending Reminder',
    bodyTemplate: 'Hi {{memberName}}, a balance of {{amount}} is pending for {{planName}}. Please contact Swimora reception if you have already paid.',
    variables: ['memberName', 'planName', 'amount'],
  },
  {
    templateKey: 'membership_expiry',
    displayName: 'Membership Expiring Soon',
    bodyTemplate: 'Reminder from Swimora: {{memberName}}, your {{planName}} membership ends on {{expiryDate}}. Renew early to keep your preferred batch slot.',
    variables: ['memberName', 'planName', 'expiryDate'],
  },
  {
    templateKey: 'membership_renewal',
    displayName: 'Renewal Confirmed',
    bodyTemplate: 'Thank you for renewing, {{memberName}}! Your {{planName}} term now runs until {{expiryDate}}.',
    variables: ['memberName', 'planName', 'expiryDate'],
  },
  {
    templateKey: 'checkin_confirmed',
    displayName: 'Check-in Confirmed',
    bodyTemplate: 'Hi {{memberName}}, your Swimora check-in for {{planName}} was recorded at {{checkInTime}}.',
    variables: ['memberName', 'planName', 'checkInTime'],
  },
  {
    templateKey: 'announcement',
    displayName: 'Important Announcement',
    bodyTemplate: 'Swimora Update: {{message}}',
    variables: ['message'],
  },
  {
    templateKey: 'attendance_reminder',
    displayName: 'Attendance Reminder (3–5 Day — Disabled Until Confirmed)',
    bodyTemplate: 'Hi {{memberName}}, we missed you at your recent {{planName}} session. Reach out to Swimora if you need help with your schedule.',
    variables: ['memberName', 'planName'],
  },
];

export function ensureSystemRoles(db) {
  const now = nowUtcIso();
  const findRole = db.prepare('SELECT id FROM roles WHERE name = ?');
  const insRole = db.prepare(
    `INSERT INTO roles (id, name, display_name, description, is_system, is_protected, created_at_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, 1, ?, ?, ?)`
  );
  const insPerm = db.prepare(
    `INSERT OR IGNORE INTO role_permissions (id, role_id, module, action, scope) VALUES (?, ?, ?, ?, ?)`
  );

  for (const def of SYSTEM_ROLE_DEFINITIONS) {
    let row = findRole.get(def.name);
    if (!row) {
      const id = randomUUID();
      insRole.run(id, def.name, def.displayName, def.description, def.isProtected ? 1 : 0, now, now);
      row = { id };
    }
    for (const p of def.permissions) {
      insPerm.run(randomUUID(), row.id, p.module, p.action, p.scope);
    }
  }
}

export function ensureCoreCatalog(db) {
  const now = nowUtcIso();
  const insProg = db.prepare(
    `INSERT OR IGNORE INTO programmes
      (id, source_code, slug, short_title, title, subtitle_tagline, discovery_summary,
       description_json, learning_focus_json, audience_label, level_label, requires_coach_assessment,
       enquiry_programme_id, pillar_id, image_url, image_alt, is_published, fee_policy, content_version, sort_order, created_at_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'team_confirmed', 1, ?, ?, ?)`
  );

  for (const p of REAL_PROGRAMMES) {
    insProg.run(
      p.id, p.sourceCode, p.id, p.shortTitle, p.title, p.subtitleTagline, p.discoverySummary,
      JSON.stringify(p.description), JSON.stringify(p.learningFocus), p.audienceLabel, p.levelLabel,
      p.requiresCoachAssessment, p.enquiryProgrammeId, p.pillarId, p.imageUrl, p.imageAlt,
      p.sortOrder, now, now
    );
  }

  const insTpl = db.prepare(
    `INSERT OR IGNORE INTO whatsapp_templates
      (id, template_key, display_name, provider_template_name, version, body_template, variables_json, is_approved, created_at_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, 1, ?, ?, 1, ?, ?)`
  );
  for (const t of DEFAULT_WHATSAPP_TEMPLATES) {
    insTpl.run(randomUUID(), t.templateKey, t.displayName, `swimora_${t.templateKey}_v1`, t.bodyTemplate, JSON.stringify(t.variables), now, now);
  }

  const insSetting = db.prepare(
    `INSERT OR IGNORE INTO system_settings (key, value_json, is_secret, updated_at_utc) VALUES (?, ?, 0, ?)`
  );
  insSetting.run('facility_timezone', JSON.stringify('Asia/Kolkata'), now);
  insSetting.run('qr_expired_policy', JSON.stringify('review'), now);
  insSetting.run('qr_grace_days', JSON.stringify(0), now);
  insSetting.run('attendance_reminder_interval_days', JSON.stringify(3), now);
  insSetting.run('attendance_reminder_sending_enabled', JSON.stringify(false), now);
  insSetting.run('corporate_exclusive_policy', JSON.stringify('exclusive_pool_or_lane'), now);
  insSetting.run('sandbox_seed_banner', JSON.stringify(false), now);
  insSetting.run('public_content_version', JSON.stringify(1), now);
}

/**
 * Seeds clearly labelled synthetic development records ONLY.
 * Never includes confidential quotations, internal project pricing, or real personal data.
 */
export function seedDevDatabase(db) {
  ensureSystemRoles(db);
  ensureCoreCatalog(db);

  const existingMembers = db.prepare('SELECT COUNT(*) AS cnt FROM members').get()?.cnt ?? 0;
  if (existingMembers > 0) {
    return { skipped: true, reason: 'Synthetic dev fixtures already present.' };
  }

  const now = nowUtcIso();
  const todayIst = toIstDateString();
  const devPass = process.env.SWIMORA_DEV_SEED_PASSWORD || 'SwimoraDev!2026';
  const roleIdByName = (name) => db.prepare('SELECT id FROM roles WHERE name = ?').get(name).id;

  // Synthetic dev staff users
  const staffDefs = [
    { id: 'usr-super', email: 'superadmin@swimora.local', name: 'Ananya Deshmukh', role: 'super_admin' },
    { id: 'usr-admin', email: 'admin@swimora.local', name: 'Rohan Kulkarni', role: 'admin' },
    { id: 'usr-reception', email: 'reception@swimora.local', name: 'Sneha Nair', role: 'reception' },
    { id: 'usr-trainer-1', email: 'trainer@swimora.local', name: 'Coach Vikram Rao', role: 'trainer' },
    { id: 'usr-trainer-2', email: 'trainer2@swimora.local', name: 'Coach Meera Iyer', role: 'trainer' },
    { id: 'usr-finance', email: 'finance@swimora.local', name: 'Karthik Menon', role: 'finance' },
    { id: 'usr-content', email: 'content@swimora.local', name: 'Priya Sharma', role: 'content' },
  ];
  const insUser = db.prepare(
    `INSERT OR IGNORE INTO users (id, email, full_name, password_hash, is_active, token_version, created_at_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, 1, 1, ?, ?)`
  );
  const insUserRole = db.prepare(
    `INSERT OR IGNORE INTO user_roles (user_id, role_id, assigned_by, assigned_at_utc) VALUES (?, ?, 'usr-super', ?)`
  );
  for (const u of staffDefs) {
    insUser.run(u.id, u.email, u.name, hashPassword(devPass), now, now);
    insUserRole.run(u.id, roleIdByName(u.role), now);
  }

  // Trainers (display profile only exposed publicly)
  const insTrainer = db.prepare(
    `INSERT OR IGNORE INTO trainers (id, user_id, display_name, specialty, public_bio, private_phone, internal_notes, is_public_profile, is_active, created_at_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`
  );
  insTrainer.run(
    'trn-vikram', 'usr-trainer-1', 'Coach Vikram Rao', 'Adult & Competitive Stroke Development',
    'Lead swimming instructor focused on water confidence, freestyle mechanics, and endurance progression.',
    '+91 90000 10001', 'INTERNAL: Morning shift lead.', now, now
  );
  insTrainer.run(
    'trn-meera', 'usr-trainer-2', 'Coach Meera Iyer', "Children's Swimming & Aqua Zumba",
    'Specialist in foundational children’s batches and high-energy aquatic fitness sessions.',
    '+91 90000 10002', 'INTERNAL: Aqua fitness certified.', now, now
  );

  // Pool Resources
  const insRes = db.prepare(
    `INSERT OR IGNORE INTO pool_resources (id, code, name, resource_type, parent_resource_id, max_swimmers, is_active, created_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
  );
  insRes.run('res-main-pool', 'MAIN-POOL', 'Main Lap Pool (All Lanes)', 'pool_area', null, 40, now);
  insRes.run('res-learner-pool', 'LEARNER-POOL', 'Learner Pool', 'pool_area', null, 20, now);
  insRes.run('res-lane-1', 'LANE-1', 'Main Pool — Lane 1', 'lane', 'res-main-pool', 10, now);
  insRes.run('res-lane-2', 'LANE-2', 'Main Pool — Lane 2', 'lane', 'res-main-pool', 10, now);

  // Plans & Fee Versions (INTERNAL approved by default; is_public = 0 keeps team-confirmed policy consistent!)
  const planDefs = [
    { id: 'plan-lw-monthly', prog: 'little-waves', name: 'Little Waves — Monthly Term', days: 30, perWeek: 3, format: 'Small group', amountMinor: 350000 },
    { id: 'plan-fs-monthly', prog: 'the-first-stroke', name: 'The First Stroke — Monthly Term', days: 30, perWeek: 3, format: 'Group', amountMinor: 400000 },
    { id: 'plan-az-monthly', prog: 'aqua-fitness', name: 'Aqua Zumba — Monthly Pass', days: 30, perWeek: 3, format: 'Group', amountMinor: 320000 },
    { id: 'plan-bb-monthly', prog: 'beyond-the-basics', name: 'Beyond the Basics — Training Term', days: 30, perWeek: 5, format: 'Small group', amountMinor: 550000 },
    { id: 'plan-fm-monthly', prog: 'family-splash', name: 'Family Splash — Shared Monthly', days: 30, perWeek: 2, format: 'Group', amountMinor: 600000 },
  ];
  const insPlan = db.prepare(
    `INSERT OR IGNORE INTO plans (id, programme_id, name, duration_days, sessions_per_week, coaching_format, renewal_rule, terms_summary, status, created_at_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, 'manual', ?, 'active', ?, ?)`
  );
  const insFee = db.prepare(
    `INSERT OR IGNORE INTO fee_versions (id, plan_id, version_number, amount_minor, currency, billing_unit, effective_from_local, is_public, approval_status, proposed_by, approved_by, approved_at_utc, notes, created_at_utc)
     VALUES (?, ?, 1, ?, 'INR', 'per month', ?, 0, 'approved', 'usr-admin', 'usr-super', ?, 'Synthetic internal fee fixture (team-confirmed publicly).', ?)`
  );
  for (const pl of planDefs) {
    insPlan.run(pl.id, pl.prog, pl.name, pl.days, pl.perWeek, pl.format, 'Synthetic dev plan terms — standard 30-day validity in Asia/Kolkata.', now, now);
    insFee.run(`fee-${pl.id}-v1`, pl.id, pl.amountMinor, addDaysLocal(todayIst, -30), now, now);
  }

  // Batches
  const batchDefs = [
    { id: 'bat-fs-morn', code: 'FS-0600', name: 'The First Stroke · Morning 6:00 AM', prog: 'the-first-stroke', plan: 'plan-fs-monthly', trainer: 'trn-vikram', res: 'res-lane-1', slot: 'Morning', start: '06:00', end: '07:00', cap: 8 },
    { id: 'bat-lw-morn', code: 'LW-0700', name: 'Little Waves · Morning 7:00 AM', prog: 'little-waves', plan: 'plan-lw-monthly', trainer: 'trn-meera', res: 'res-learner-pool', slot: 'Morning', start: '07:00', end: '08:00', cap: 6 },
    { id: 'bat-az-morn', code: 'AZ-0930', name: 'Aqua Zumba · Morning 9:30 AM', prog: 'aqua-fitness', plan: 'plan-az-monthly', trainer: 'trn-meera', res: 'res-main-pool', slot: 'Morning', start: '09:30', end: '10:30', cap: 12 },
    { id: 'bat-fm-eve', code: 'FM-1700', name: 'Family Splash · Evening 5:00 PM', prog: 'family-splash', plan: 'plan-fm-monthly', trainer: 'trn-vikram', res: 'res-lane-2', slot: 'Evening', start: '17:00', end: '18:00', cap: 8 },
  ];
  const insBatch = db.prepare(
    `INSERT OR IGNORE INTO batches (id, code, name, programme_id, plan_id, trainer_id, resource_id, slot_group, days_of_week_json, start_time_local, end_time_local, capacity, is_public, status, created_at_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[0,1,2,3,4,5,6]', ?, ?, ?, 1, 'active', ?, ?)`
  );
  for (const b of batchDefs) {
    insBatch.run(b.id, b.code, b.name, b.prog, b.plan, b.trainer, b.res, b.slot, b.start, b.end, b.cap, now, now);
  }

  // Generate dated sessions for -2 days to +14 days around today IST
  const insSess = db.prepare(
    `INSERT OR IGNORE INTO dated_sessions (id, batch_id, session_date_local, start_time_local, end_time_local, starts_at_utc, ends_at_utc, trainer_id, resource_id, capacity, status, created_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)`
  );
  const insResv = db.prepare(
    `INSERT OR IGNORE INTO resource_reservations (id, resource_id, reservation_type, dated_session_id, reservation_date_local, start_time_local, end_time_local, exclusive_use, seats_reserved, status, created_at_utc)
     VALUES (?, ?, 'session', ?, ?, ?, ?, 0, ?, 'active', ?)`
  );
  for (let offset = -2; offset <= 14; offset++) {
    const d = addDaysLocal(todayIst, offset);
    for (const b of batchDefs) {
      const sid = `sess-${b.id}-${d}`;
      insSess.run(sid, b.id, d, b.start, b.end, istLocalToUtcIso(d, b.start), istLocalToUtcIso(d, b.end), b.trainer, b.res, b.cap, now);
      insResv.run(`resv-${sid}`, b.res, sid, d, b.start, b.end, b.cap, now);
    }
  }

  // Synthetic contacts (1 guardian representing 2 sibling swimmers!)
  const insContact = db.prepare(
    `INSERT INTO contacts (id, full_name, phone, email, whatsapp_opt_in, follow_up_consent, consent_updated_at_utc, created_at_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`
  );
  insContact.run('cnt-parent-rao', 'Priya Rao (Sample Guardian)', '+91 90000 20001', 'priya.rao@example.test', 1, now, now, now);
  insContact.run('cnt-arjun', 'Arjun Verma (Sample)', '+91 90000 20002', 'arjun.verma@example.test', 1, now, now, now);
  insContact.run('cnt-kavya', 'Kavya Nair (Sample)', '+91 90000 20003', 'kavya.nair@example.test', 0, now, now, now);
  insContact.run('cnt-dev', 'Dev Patel (Sample)', '+91 90000 20004', 'dev.patel@example.test', 1, now, now, now);

  // Synthetic members
  const insMember = db.prepare(
    `INSERT INTO members (id, member_code, full_name, learner_age, experience_level, is_minor, status, whatsapp_opt_in, created_at_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insRel = db.prepare(
    `INSERT INTO contact_member_relationships (id, contact_id, member_id, relationship_type, is_primary, created_at_utc)
     VALUES (?, ?, ?, ?, 1, ?)`
  );
  // Two distinct child swimmers sharing one guardian contact
  insMember.run('mem-aarav', 'M-001', 'Aarav Rao', 7, 'Beginner', 1, 'active', 1, now, now);
  insRel.run(randomUUID(), 'cnt-parent-rao', 'mem-aarav', 'guardian_and_payer', now);
  insMember.run('mem-diya', 'M-002', 'Diya Rao', 10, 'Some experience', 1, 'active', 1, now, now);
  insRel.run(randomUUID(), 'cnt-parent-rao', 'mem-diya', 'guardian_and_payer', now);

  insMember.run('mem-arjun', 'M-003', 'Arjun Verma', 29, 'Beginner', 0, 'active', 1, now, now);
  insRel.run(randomUUID(), 'cnt-arjun', 'mem-arjun', 'self', now);
  insMember.run('mem-kavya', 'M-004', 'Kavya Nair', 34, 'Some experience', 0, 'active', 0, now, now);
  insRel.run(randomUUID(), 'cnt-kavya', 'mem-kavya', 'self', now);
  insMember.run('mem-dev', 'M-005', 'Dev Patel', 26, 'Beginner', 0, 'active', 1, now, now);
  insRel.run(randomUUID(), 'cnt-dev', 'mem-dev', 'self', now);

  // Terms, Allocations, Passes, Charges, Payments
  const insTerm = db.prepare(
    `INSERT INTO membership_terms (id, member_id, plan_id, fee_version_id, payer_contact_id, agreed_amount_minor, currency, agreed_terms_snapshot, start_date_local, end_date_local, status, created_by, created_at_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, 'INR', 'Sample 30-day term.', ?, ?, ?, 'usr-admin', ?, ?)`
  );
  const insAlloc = db.prepare(
    `INSERT INTO member_allocations (id, member_id, membership_term_id, batch_id, effective_from_local, effective_to_local, status, created_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`
  );
  const insPass = db.prepare(
    `INSERT INTO member_passes (id, member_id, token, status, issued_at_utc, issued_by)
     VALUES (?, ?, ?, 'active', ?, 'usr-reception')`
  );
  const insCharge = db.prepare(
    `INSERT INTO charges (id, charge_number, member_id, payer_contact_id, membership_term_id, fee_version_id, description, amount_minor, currency, due_date_local, status, created_by, created_at_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, ?, 'usr-finance', ?, ?)`
  );

  // Aarav (active, paid)
  insTerm.run('term-aarav-1', 'mem-aarav', 'plan-lw-monthly', 'fee-plan-lw-monthly-v1', 'cnt-parent-rao', 350000, addDaysLocal(todayIst, -10), addDaysLocal(todayIst, 20), 'active', now, now);
  insAlloc.run('alloc-aarav-1', 'mem-aarav', 'term-aarav-1', 'bat-lw-morn', addDaysLocal(todayIst, -10), addDaysLocal(todayIst, 20), now);
  insPass.run('pass-aarav-1', 'mem-aarav', 'SWMP-DEMO-AARAV-001', now);
  insCharge.run('chg-aarav-1', 'CHG-2026-0001', 'mem-aarav', 'cnt-parent-rao', 'term-aarav-1', 'fee-plan-lw-monthly-v1', 'Little Waves Monthly', 350000, addDaysLocal(todayIst, -10), 'paid', now, now);

  // Diya (active, expiring soon in 3 days, paid)
  insTerm.run('term-diya-1', 'mem-diya', 'plan-lw-monthly', 'fee-plan-lw-monthly-v1', 'cnt-parent-rao', 350000, addDaysLocal(todayIst, -27), addDaysLocal(todayIst, 3), 'active', now, now);
  insAlloc.run('alloc-diya-1', 'mem-diya', 'term-diya-1', 'bat-lw-morn', addDaysLocal(todayIst, -27), addDaysLocal(todayIst, 3), now);
  insPass.run('pass-diya-1', 'mem-diya', 'SWMP-DEMO-DIYA-002', now);
  insCharge.run('chg-diya-1', 'CHG-2026-0002', 'mem-diya', 'cnt-parent-rao', 'term-diya-1', 'fee-plan-lw-monthly-v1', 'Little Waves Monthly', 350000, addDaysLocal(todayIst, -27), 'paid', now, now);

  // Arjun (active, partial balance ₹1,500 due)
  insTerm.run('term-arjun-1', 'mem-arjun', 'plan-fs-monthly', 'fee-plan-fs-monthly-v1', 'cnt-arjun', 400000, addDaysLocal(todayIst, -5), addDaysLocal(todayIst, 25), 'active', now, now);
  insAlloc.run('alloc-arjun-1', 'mem-arjun', 'term-arjun-1', 'bat-fs-morn', addDaysLocal(todayIst, -5), addDaysLocal(todayIst, 25), now);
  insPass.run('pass-arjun-1', 'mem-arjun', 'SWMP-DEMO-ARJUN-003', now);
  insCharge.run('chg-arjun-1', 'CHG-2026-0003', 'mem-arjun', 'cnt-arjun', 'term-arjun-1', 'fee-plan-fs-monthly-v1', 'The First Stroke Monthly', 400000, todayIst, 'partial', now, now);

  // Kavya (active, Aqua Zumba, paid, opted OUT of WhatsApp)
  insTerm.run('term-kavya-1', 'mem-kavya', 'plan-az-monthly', 'fee-plan-az-monthly-v1', 'cnt-kavya', 320000, addDaysLocal(todayIst, -8), addDaysLocal(todayIst, 22), 'active', now, now);
  insAlloc.run('alloc-kavya-1', 'mem-kavya', 'term-kavya-1', 'bat-az-morn', addDaysLocal(todayIst, -8), addDaysLocal(todayIst, 22), now);
  insPass.run('pass-kavya-1', 'mem-kavya', 'SWMP-DEMO-KAVYA-004', now);
  insCharge.run('chg-kavya-1', 'CHG-2026-0004', 'mem-kavya', 'cnt-kavya', 'term-kavya-1', 'fee-plan-az-monthly-v1', 'Aqua Zumba Monthly', 320000, addDaysLocal(todayIst, -8), 'paid', now, now);

  // Dev (expired yesterday, unpaid balance)
  insTerm.run('term-dev-1', 'mem-dev', 'plan-fs-monthly', 'fee-plan-fs-monthly-v1', 'cnt-dev', 400000, addDaysLocal(todayIst, -31), addDaysLocal(todayIst, -1), 'expired', now, now);
  insAlloc.run('alloc-dev-1', 'mem-dev', 'term-dev-1', 'bat-fs-morn', addDaysLocal(todayIst, -31), addDaysLocal(todayIst, -1), now);
  insPass.run('pass-dev-1', 'mem-dev', 'SWMP-DEMO-DEV-005', now);
  insCharge.run('chg-dev-1', 'CHG-2026-0005', 'mem-dev', 'cnt-dev', 'term-dev-1', 'fee-plan-fs-monthly-v1', 'The First Stroke Monthly (Expired)', 400000, addDaysLocal(todayIst, -1), 'open', now, now);

  // Sample receipts (one family receipt split across Aarav & Diya!)
  const insPay = db.prepare(
    `INSERT INTO payments (id, receipt_number, payer_contact_id, member_id, method, amount_minor, currency, reference_no, received_date_local, status, notes, recorded_by, created_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, 'INR', ?, ?, 'captured', ?, 'usr-finance', ?)`
  );
  const insPayAlloc = db.prepare(
    `INSERT INTO payment_allocations (id, payment_id, charge_id, amount_minor, created_at_utc) VALUES (?, ?, ?, ?, ?)`
  );
  insPay.run('pay-rao-1', 'RCP-2026-0001', 'cnt-parent-rao', null, 'upi_manual', 700000, 'DEMO-UPI-1001', addDaysLocal(todayIst, -10), 'Family receipt covering Aarav & Diya', now);
  insPayAlloc.run(randomUUID(), 'pay-rao-1', 'chg-aarav-1', 350000, now);
  insPayAlloc.run(randomUUID(), 'pay-rao-1', 'chg-diya-1', 350000, now);

  insPay.run('pay-arjun-1', 'RCP-2026-0002', 'cnt-arjun', 'mem-arjun', 'cash', 250000, 'DEMO-CASH-1002', addDaysLocal(todayIst, -5), 'Partial payment', now);
  insPayAlloc.run(randomUUID(), 'pay-arjun-1', 'chg-arjun-1', 250000, now);

  insPay.run('pay-kavya-1', 'RCP-2026-0003', 'cnt-kavya', 'mem-kavya', 'bank_transfer', 320000, 'DEMO-NEFT-1003', addDaysLocal(todayIst, -8), 'Full term payment', now);
  insPayAlloc.run(randomUUID(), 'pay-kavya-1', 'chg-kavya-1', 320000, now);

  // Sample today's accepted check-in & flagged expired scan
  const fsTodayId = `sess-bat-fs-morn-${todayIst}`;
  const lwTodayId = `sess-bat-lw-morn-${todayIst}`;
  db.prepare(
    `INSERT INTO scan_attempts (id, pass_token_prefix, pass_id, member_id, dated_session_id, batch_id, scanned_at_utc, local_date, local_time, membership_status_snapshot, outcome, reason, needs_review, scanned_by)
     VALUES ('scn-1', 'SWMP-DEMO-AAR', 'pass-aarav-1', 'mem-aarav', ?, 'bat-lw-morn', ?, ?, '07:02', 'active', 'accepted', 'Valid pass', 0, 'usr-reception')`
  ).run(lwTodayId, now, todayIst);
  db.prepare(
    `INSERT INTO attendance_records (id, member_id, dated_session_id, batch_id, membership_term_id, scan_attempt_id, attendance_date_local, check_in_at_utc, status, source, recorded_by)
     VALUES ('att-1', 'mem-aarav', ?, 'bat-lw-morn', 'term-aarav-1', 'scn-1', ?, ?, 'present', 'qr_scan', 'usr-reception')`
  ).run(lwTodayId, todayIst, now);

  db.prepare(
    `INSERT INTO scan_attempts (id, pass_token_prefix, pass_id, member_id, dated_session_id, batch_id, scanned_at_utc, local_date, local_time, membership_status_snapshot, outcome, reason, needs_review, scanned_by)
     VALUES ('scn-2', 'SWMP-DEMO-DEV', 'pass-dev-1', 'mem-dev', ?, 'bat-fs-morn', ?, ?, '06:06', 'expired', 'expired_flagged', 'Membership expired yesterday', 1, 'usr-reception')`
  ).run(fsTodayId, now, todayIst);

  // Sample Enquiries
  const insEnq = db.prepare(
    `INSERT INTO enquiries (id, reference_id, client_submission_id, full_name, is_child_enquiry, guardian_name, contact_number, email, learner_age, programme_id, experience_level, preferred_session, preferred_coaching_format, source_page, follow_up_consent, whatsapp_consent, status, owner_user_id, created_at_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`
  );
  insEnq.run('enq-1', 'SWM-DEMO01', 'seed-enq-1', 'Riya Sen (Sample)', 1, 'Neha Sen', '+91 90000 30001', 'neha.sen@example.test', 6, 'little-waves', 'Beginner', 'Morning', 'Small group', '/#programme-little-waves', 1, 'new', null, now, now);
  insEnq.run('enq-2', 'SWM-DEMO02', 'seed-enq-2', 'Siddharth Rao (Sample)', 0, null, '+91 90000 30002', 'sid@example.test', 31, 'the-first-stroke', 'Beginner', 'Morning', 'Group', '/#programme-the-first-stroke', 1, 'assigned', 'usr-admin', now, now);
  insEnq.run('enq-3', 'SWM-DEMO03', 'seed-enq-3', 'Meenakshi Iyer (Sample)', 0, null, '+91 90000 30003', null, 28, 'aqua-zumba', 'Some experience', 'Morning', 'Group', '/#programme-aqua-fitness', 0, 'callback_due', 'usr-admin', now, now);

  // Sample Corporate Request
  db.prepare(
    `INSERT INTO corporate_requests (id, reference_id, organisation_name, coordinator_name, coordinator_phone, coordinator_email, group_size, requested_date_local, start_time_local, end_time_local, resource_id, trainer_id, exclusive_use, status, notes, source, created_at_utc, updated_at_utc)
     VALUES ('corp-1', 'CRP-DEMO01', 'Coastal Tech Systems (Sample)', 'Vikash Jain', '+91 90000 40001', 'vikash@example.test', 18, ?, '11:00', '12:30', 'res-main-pool', 'trn-vikram', 1, 'requested', 'Team wellness swim inquiry (pending review).', 'public', ?, ?)`
  ).run(addDaysLocal(todayIst, 5), now, now);

  // Sample AI Knowledge Documents: 1 Published Public Guide, 1 Private Internal SOP (NO quotation prices!)
  db.prepare(
    `INSERT INTO documents (id, title, file_name, mime_type, audience, access_class, owner_user_id, status, current_version_id, created_at_utc, updated_at_utc)
     VALUES ('doc-pub-faq', 'Swimora Programme & Admissions Guide', 'programme-guide.md', 'text/markdown', 'public', 'public', 'usr-super', 'published', 'docv-pub-1', ?, ?)`
  ).run(now, now);
  db.prepare(
    `INSERT INTO document_versions (id, document_id, version_number, storage_path, sha256_hash, extracted_text, effective_from_local, effective_to_local, status, reviewed_by, approved_by, approved_at_utc, created_at_utc)
     VALUES ('docv-pub-1', 'doc-pub-faq', 1, 'seed/programme-guide.md', 'seed-hash-public-1', ?, ?, ?, 'published', 'usr-admin', 'usr-super', ?, ?)`
  ).run(
    'Fees are confirmed directly by the Swimora Admissions team based on age group, batch, and coaching format. Coach assessment is required for Beyond the Basics.',
    addDaysLocal(todayIst, -30), addDaysLocal(todayIst, 365), now, now
  );
  db.prepare(
    `INSERT INTO document_sections (id, document_id, version_id, section_index, heading, page_number, content_text, redacted_text, audience, is_approved, is_published, effective_from_local, effective_to_local, created_at_utc)
     VALUES
     ('dsec-pub-1', 'doc-pub-faq', 'docv-pub-1', 1, 'Fees & Enrolment Policy', 1, 'Fees depend on age group, swimming ability, coaching format, and batch timing. The SWIMORA team confirms exact fees and enrolment availability before payment.', NULL, 'public', 1, 1, ?, ?, ?),
     ('dsec-pub-2', 'doc-pub-faq', 'docv-pub-1', 2, 'Advanced Training Eligibility', 1, 'Beyond the Basics is intended for intermediate and advanced swimmers and is subject to coach assessment and programme availability.', NULL, 'public', 1, 1, ?, ?, ?)`
  ).run(addDaysLocal(todayIst, -30), addDaysLocal(todayIst, 365), now, addDaysLocal(todayIst, -30), addDaysLocal(todayIst, 365), now);

  db.prepare(
    `INSERT INTO documents (id, title, file_name, mime_type, audience, access_class, owner_user_id, status, current_version_id, created_at_utc, updated_at_utc)
     VALUES ('doc-priv-sop', 'Internal Staff Reception SOP (Confidential)', 'staff-sop.md', 'text/markdown', 'private', 'confidential', 'usr-super', 'draft', 'docv-priv-1', ?, ?)`
  ).run(now, now);
  db.prepare(
    `INSERT INTO document_versions (id, document_id, version_number, storage_path, sha256_hash, extracted_text, effective_from_local, status, created_at_utc)
     VALUES ('docv-priv-1', 'doc-priv-sop', 1, 'seed/staff-sop.md', 'seed-hash-priv-1', 'CONFIDENTIAL: Internal escalation notes and drawer handover checklist.', ?, 'draft', ?)`
  ).run(todayIst, now);
  db.prepare(
    `INSERT INTO document_sections (id, document_id, version_id, section_index, heading, page_number, content_text, audience, is_approved, is_published, created_at_utc)
     VALUES ('dsec-priv-1', 'doc-priv-sop', 'docv-priv-1', 1, 'Internal Escalation Rules', 1, 'CONFIDENTIAL INTERNAL SECRET: Escalate all pass disputes to the shift supervisor. Do not share publicly.', 'private', 0, 0, ?)`
  ).run(now);

  // Mark database as containing synthetic dev data
  db.prepare(
    `INSERT OR REPLACE INTO system_settings (key, value_json, is_secret, updated_at_utc) VALUES ('sandbox_seed_banner', 'true', 0, ?)`
  ).run(now);

  return { skipped: false, membersSeeded: 5, usersSeeded: staffDefs.length, devPasswordHint: 'Set via SWIMORA_DEV_SEED_PASSWORD (synthetic dev only)' };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const db = openDatabase(DEFAULT_DB_PATH);
  try {
    runMigrationsUp(db);
    const result = seedDevDatabase(db);
    console.log(JSON.stringify(result));
  } finally {
    db.close();
  }
}
