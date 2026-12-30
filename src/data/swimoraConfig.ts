/**
 * SWIMORA — Centralized Configuration & Single Shared Data Source
 *
 * All real programmes, pillars, coaching ratios, indicative IST schedule windows,
 * verified-only contact details, and exact enquiry payload IDs are centralized here.
 * Editorial copy follows Swimora Content 09.12(1).docx, with the approved hero
 * tagline/CTA composition from the redesign brief (original opening paragraphs
 * preserved cleanly in `introSection`).
 */

import type {
  CoachingFormatChoice,
  EnquiryProgrammeId,
  PreferredSession,
} from '../utils/enquiryValidation';

export interface VerifiedField<T = string> {
  value: T | null;
  verified: boolean;
  internalNote: string;
}

export interface SwimoraContactConfig {
  address: VerifiedField<string>;
  phone: VerifiedField<{ display: string; raw: string }>;
  whatsapp: VerifiedField<{ display: string; numberDigits: string; defaultMessage: string }>;
  email: VerifiedField<string>;
  googleMapsUrl: VerifiedField<string>;
  socialLinks: {
    instagram: VerifiedField<string>;
    facebook: VerifiedField<string>;
  };
  privacyPolicyUrl: VerifiedField<string>;
}

export type ExperiencePillarId = 'learn' | 'train' | 'move' | 'connect' | 'unwind';

export interface ExperiencePillar {
  id: ExperiencePillarId;
  tabLabel: string;
  heading: string;
  shortDesc: string;
  ctaLabel: string;
  targetAnchor: string;
  linkedProgrammeIds: string[];
  image: string;
  imageAlt: string;
}

export interface SwimmingProgramme {
  id: string;
  sourceCode: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
  title: string;
  shortTitle: string;
  subtitleTagline: string;
  discoverySummary: string;
  descriptionParagraphs: string[];
  learningFocusTitle?: string;
  learningFocus?: string[];
  audience?: string;
  requiresCoachAssessment?: boolean;
  ctaLabel: string;
  enquiryProgrammeId: EnquiryProgrammeId;
  additionalEnquiryOptions?: Array<{
    enquiryProgrammeId: EnquiryProgrammeId;
    label: string;
  }>;
  pillarId: ExperiencePillarId;
  image: string;
  imageAlt: string;
  amountInr: number | null;
  currency: 'INR';
  feeUnit: string | null;
  feeStatus: 'unconfirmed' | 'draft' | 'confirmed';
}

export interface CoachingFormatOption {
  id: 'personal-1-1' | 'small-group-3-1' | 'group-7-1' | 'couples-family';
  title: string;
  tagline?: string;
  description: string;
  enquiryCoachingFormat: CoachingFormatChoice;
  enquiryProgrammeId?: EnquiryProgrammeId;
}

export type ScheduleRecordStatus = 'draft' | 'indicative' | 'approved';

export interface ScheduleWindow {
  id: string;
  sessionGroup: 'Morning' | 'Afternoon / Evening' | 'Evening';
  timeLabel: string;
  timezone: 'Asia/Kolkata';
  selectableSessions: PreferredSession[];
  status: ScheduleRecordStatus;
}

export interface ApprovedInrPlanFixture {
  id: string;
  programmeId: EnquiryProgrammeId;
  name: string;
  amountInr: number;
  currency: 'INR';
  unit: string;
  status: 'confirmed';
  terms: string[];
}

export interface GalleryPhoto {
  id: string;
  title: string;
  image: string;
  alt: string;
  caption: string;
}

export const SWIMORA_CONFIG = {
  brand: {
    name: 'Swimora',
    displayName: 'SWIMORA',
    tagline: 'Where water meets possibility.',
    timezone: 'Asia/Kolkata' as const,
    snapshotHeading: 'SWIMORA',
    snapshotSubheading: 'Where Water Meets Possibility.',
    snapshot:
      'A place where swimming, aquatic fitness and recreation come together — with experiences for beginners, children, adults, families, fitness enthusiasts and swimmers who want to progress further.',
    pillarsHeading: 'The five experience pillars',
    pillarDefinitions: [
      {
        id: 'learn' as ExperiencePillarId,
        label: 'LEARN',
        text: 'Swimming education for children and adults, including those taking their first steps in the water.',
      },
      {
        id: 'train' as ExperiencePillarId,
        label: 'TRAIN',
        text: 'Technique development and structured coaching for swimmers who want to improve and pursue competitive goals.',
      },
      {
        id: 'move' as ExperiencePillarId,
        label: 'MOVE',
        text: 'Aqua Zumba and aquatic fitness experiences that bring energy and enjoyment to exercise.',
      },
      {
        id: 'connect' as ExperiencePillarId,
        label: 'CONNECT',
        text: 'Swimming experiences for couples and families, subject to programme availability.',
      },
      {
        id: 'unwind' as ExperiencePillarId,
        label: 'UNWIND',
        text: 'Recreational swimming and time in the water for enjoyment and relaxation.',
      },
    ],
  },

  /** Concise underwater hero per desktop direction brief. */
  hero: {
    headingLine1: 'Where water',
    headingLine2Prefix: 'meets',
    headingHighlight: 'possibility.',
    intro: 'Learn to swim, train for competition or stay active with Aqua Zumba.',
    primaryCtaLabel: 'Explore programmes',
    primaryCtaHref: '#find-your-programme',
    secondaryCtaLabel: 'View schedule',
    secondaryCtaHref: '#schedule',
  },

  /** Preserved opening paragraphs from Swimora Content 09.12(1).docx alongside Introductory section. */
  introSection: {
    heading: 'Different Goals. One Place to Begin.',
    openingParagraphs: [
      'From first-time swimmers to passionate athletes, from aquatic fitness enthusiasts to families looking for time together, SWIMORA brings different water experiences under one roof.',
      'Whether you want to learn a life skill, improve your swimming, work towards a sporting goal, enjoy Aqua Zumba or simply make time for the water, there is a place for you here.',
    ],
    paragraphs: [
      'At SWIMORA, we believe there is no single reason to get into the water. For some, it is about learning an essential life skill. For others, it is about building confidence, improving fitness, training for competition or enjoying a refreshing break from everyday routines.',
      'Created by trainers with hands-on experience across the city, SWIMORA brings swimming education, aquatic fitness and recreational experiences together in one welcoming space. Whatever brings you to the water, we want to help you make the most of it.',
    ],
    ctaLabel: 'GET TO KNOW SWIMORA',
    ctaHref: '#about',
  },

  contact: {
    address: { value: null, verified: false, internalNote: 'Awaiting full postal address.' },
    phone: { value: null, verified: false, internalNote: 'Awaiting contact number.' },
    whatsapp: { value: null, verified: false, internalNote: 'Awaiting WhatsApp number.' },
    email: { value: null, verified: false, internalNote: 'Awaiting official email address.' },
    googleMapsUrl: { value: null, verified: false, internalNote: 'Awaiting verified Google Maps link.' },
    socialLinks: {
      instagram: { value: null, verified: false, internalNote: 'Awaiting official Instagram link.' },
      facebook: { value: null, verified: false, internalNote: 'Awaiting official Facebook link.' },
    },
    privacyPolicyUrl: { value: null, verified: false, internalNote: 'Awaiting privacy policy link.' },
  } as SwimoraContactConfig,

  experiencesHeading: 'Explore the SWIMORA experience',
  experiencePillars: [
    {
      id: 'learn',
      tabLabel: 'LEARN',
      heading: 'LEARN TO SWIM',
      shortDesc:
        'Start with the basics, build water confidence and develop swimming skills through guided learning. Programmes are designed for children and adults at different stages of their swimming journey.',
      ctaLabel: 'EXPLORE SWIMMING PROGRAMMES',
      targetAnchor: '#programme-little-waves',
      linkedProgrammeIds: ['little-waves', 'the-first-stroke'],
      image: '/images/kids-lesson.jpg',
      imageAlt: 'Guided children swimming lesson (illustrative photograph)',
    },
    {
      id: 'train',
      tabLabel: 'TRAIN',
      heading: 'TRAIN TO GO FURTHER',
      shortDesc:
        'For swimmers who are ready to refine their technique, build endurance and work towards higher levels of performance. Training options and eligibility can be discussed with our team.',
      ctaLabel: 'DISCOVER COACHING',
      targetAnchor: '#coaching',
      linkedProgrammeIds: ['beyond-the-basics'],
      image: '/images/swimmer-freestyle.jpg',
      imageAlt: 'Swimmer refining freestyle technique (illustrative photograph)',
    },
    {
      id: 'move',
      tabLabel: 'MOVE',
      heading: 'MOVE WITH AQUA FITNESS',
      shortDesc:
        'Bring a fresh rhythm to your fitness routine with Aqua Zumba and aquatic fitness experiences. Enjoy movement, music and the energy of exercising in water.',
      ctaLabel: 'EXPLORE AQUA FITNESS',
      targetAnchor: '#programme-aqua-fitness',
      linkedProgrammeIds: ['aqua-fitness'],
      image: '/images/aqua-fitness.jpg',
      imageAlt: 'Group aquatic fitness session (illustrative photograph)',
    },
    {
      id: 'connect',
      tabLabel: 'CONNECT',
      heading: 'MAKE TIME TOGETHER',
      shortDesc:
        'Swimming can be a shared experience. Explore specially arranged options for couples and families, subject to availability and scheduling.',
      ctaLabel: 'ENQUIRE ABOUT GROUP SESSIONS',
      targetAnchor: '#programme-family-splash',
      linkedProgrammeIds: ['swim-together', 'family-splash'],
      image: '/images/hero-pool.jpg',
      imageAlt: 'Swimming pool space (illustrative photograph)',
    },
    {
      id: 'unwind',
      tabLabel: 'UNWIND',
      heading: 'TAKE A MOMENT TO UNWIND',
      shortDesc:
        'Sometimes, getting into the water is simply about enjoyment. Discover recreational swimming options and make room for a little more time in the pool.',
      ctaLabel: 'ASK ABOUT RECREATIONAL SWIMMING',
      targetAnchor: '#programme-recreational-swimming',
      linkedProgrammeIds: ['recreational-swimming'],
      image: '/images/evening-pool.jpg',
      imageAlt: 'Evening swimming pool (illustrative photograph)',
    },
  ] as ExperiencePillar[],

  homeWhyPreview: {
    eyebrow: 'Why SWIMORA?',
    heading: 'Built on Experience. Open to Every Aspiration.',
    intro:
      'SWIMORA is shaped by the experience of trainers who have worked with children, women and men across the city. Their journey through swimming instruction and aquatic fitness has shown them that every person comes to the water with a different goal.',
    bullets: [
      'Experience across different age groups and learning needs.',
      'Swimming programmes for beginners and those looking to improve.',
      'A coaching approach that recognises different abilities and goals.',
      'Aqua Zumba and aquatic fitness as part of a broader water-based experience.',
      'Options for individual coaching and group learning, subject to availability.',
      'A welcoming approach to learning, training and recreation.',
    ],
    closing: 'Whatever your reason for being here, there is room to find your own way in the water.',
    ctaLabel: 'WHAT MAKES SWIMORA DIFFERENT?',
    ctaHref: '#why-swimora',
  },

  homeClosingCta: {
    heading: 'Your Next Chapter Could Begin in the Water.',
    body: 'A first swimming lesson. A new fitness routine. A goal worth training for. Or simply time well spent. Take the first step and find out what SWIMORA has to offer.',
    primaryLabel: 'ENQUIRE NOW',
    secondaryLabel: 'CONTACT OUR TEAM',
  },

  about: {
    sectionTitle: 'ABOUT SWIMORA',
    storyEyebrow: 'The Story Behind SWIMORA',
    storyHeading: 'A Vision That Took Shape in the Water.',
    storyParagraphs: [
      'Some ideas grow from experience. SWIMORA is one of them.',
      'Our founders are swimming and fitness trainers who have spent years working with children, women and men across the city. Through their work at private swimming pools, they have helped people take their first steps in the water, develop their swimming skills, build confidence and discover the benefits of aquatic fitness.',
      'Their work has extended beyond conventional swimming instruction. With a passion for making fitness engaging and accessible, they also brought Aqua Zumba to the city for the first time. This experience helped them reach people with different interests, abilities and fitness goals.',
      'Working across different facilities gave them a close understanding of what swimmers and fitness enthusiasts look for in a place of their own. They saw beginners who needed patient guidance, children learning an important life skill, adults looking for a fresh start, fitness enthusiasts seeking new ways to move and experienced swimmers aiming to improve their performance.',
      'They began to imagine a space that could bring these different needs together — a place with room for learning, training, aquatic fitness and recreation.',
      'That vision is SWIMORA.',
      'More than a place to swim, SWIMORA is being created as a welcoming aquatic space where people can pursue their own goals in and around the water. Whether you are here to learn, improve, compete, move, connect or unwind, we want your experience to feel purposeful and rewarding.',
    ],
    closingLine: 'Different people. Different purposes. One shared love for the water.',
    missionTitle: 'What Moves Us — Our Mission',
    missionText:
      'To make quality swimming education and aquatic experiences accessible to people with different ages, abilities and aspirations. Through considered coaching, engaging fitness experiences and opportunities for recreation, we aim to help more people discover the value and enjoyment of being in the water.',
    visionTitle: 'The World We Imagine — Our Vision',
    visionText:
      'To create an inclusive aquatic destination where swimming, fitness and recreation come together — inspiring more people to learn, stay active, pursue their goals and make the water a meaningful part of their lives.',
    coachingApproachTitle: 'The Way We Believe in Coaching',
    coachingApproachIntro: [
      'Every swimmer has a different starting point. Some are discovering the water for the first time; others are building on skills they already have. Some want to become confident independent swimmers, while others have specific performance goals.',
      "Our approach is guided by the understanding that progress takes practice, patience and the right instruction. We aim to make learning structured, encouraging and responsive to each swimmer's needs.",
    ],
    coachingPrinciples: [
      { title: 'Start with the learner:', description: 'understand their current ability and goals.' },
      { title: 'Build strong foundations:', description: 'develop water confidence and essential skills before progressing.' },
      { title: 'Respect individual pace:', description: 'recognise that learners develop in different ways.' },
      { title: 'Encourage consistent practice:', description: 'make progress through guidance and repetition.' },
      { title: 'Keep the experience positive:', description: 'create an atmosphere where learners feel supported.' },
    ],
    journeyTitle: 'Our Journey',
    journeyText:
      'The experience behind SWIMORA has been built through years of coaching and aquatic fitness work across the city. Since 2020, the team’s journey has been shaped by the people they have trained, the skills they have helped develop and the belief that more people should have access to quality swimming education.',
  },

  programmesIntro: {
    eyebrow: 'SWIMMING & AQUATIC PROGRAMMES',
    heading: 'Find Your Way Into the Water.',
    lead: 'Whether you are learning your first stroke, improving your technique, looking for a new way to stay active or hoping to take your swimming further, explore the experiences available at SWIMORA.',
    notice:
      'Programme availability, age eligibility, batch sizes and schedules should be confirmed with the SWIMORA team before enrolment.',
  },

  programmes: [
    {
      id: 'little-waves',
      sourceCode: 'A',
      title: "A. LITTLE WAVES — Children's Swimming",
      shortTitle: 'Little Waves',
      subtitleTagline: 'Big Beginnings Start with Little Strokes.',
      discoverySummary: 'Children within the age groups confirmed by SWIMORA.',
      descriptionParagraphs: [
        "A child's first experiences in the water can be exciting, memorable and full of discovery. Our children's swimming programme is intended to help young learners become familiar with the aquatic environment and gradually develop foundational swimming skills.",
        "With age-appropriate instruction and guided practice, children can work towards greater comfort, coordination and confidence in the water. Learning goals and progression will be suited to each child's starting point.",
      ],
      learningFocusTitle: 'Learning focus:',
      learningFocus: [
        'Water familiarisation and confidence.',
        'Basic floating, movement and breath-control skills, as appropriate to the learner.',
        'Foundational swimming techniques.',
        'Coordination and guided skill development.',
        "Progression at a pace suited to the child's ability.",
      ],
      audience: 'Children within the age groups confirmed by SWIMORA.',
      ctaLabel: "ENQUIRE ABOUT CHILDREN'S BATCHES",
      enquiryProgrammeId: 'little-waves',
      pillarId: 'learn',
      image: '/images/kids-lesson.jpg',
      imageAlt: "Children's swimming lesson with instructor (illustrative photograph)",
      amountInr: null,
      currency: 'INR',
      feeUnit: null,
      feeStatus: 'unconfirmed',
    },
    {
      id: 'the-first-stroke',
      sourceCode: 'B',
      title: 'B. THE FIRST STROKE — Adult Swimming',
      shortTitle: 'The First Stroke',
      subtitleTagline: "It's Never Too Late to Begin.",
      discoverySummary: 'Adults who are beginners, returning swimmers or learners looking to improve.',
      descriptionParagraphs: [
        'Whether swimming is something you have always wanted to learn or a skill you are ready to return to, you deserve a comfortable place to begin.',
        'The adult swimming programme welcomes learners who are new to swimming as well as those who want to strengthen their existing skills. Learning can begin with water familiarisation and progress towards foundational techniques and greater swimming confidence.',
      ],
      learningFocusTitle: 'Learning focus:',
      learningFocus: [
        'Water familiarisation and confidence-building.',
        'Foundational swimming skills.',
        'Breathing, coordination and movement.',
        'Stroke development and technique refinement.',
        "Guided practice suited to the learner's ability.",
      ],
      audience: 'Adults who are beginners, returning swimmers or learners looking to improve.',
      ctaLabel: 'ENQUIRE ABOUT ADULT SWIMMING',
      enquiryProgrammeId: 'the-first-stroke',
      pillarId: 'learn',
      image: '/images/swimmer-freestyle.jpg',
      imageAlt: 'Adult swimmer performing freestyle stroke (illustrative photograph)',
      amountInr: null,
      currency: 'INR',
      feeUnit: null,
      feeStatus: 'unconfirmed',
    },
    {
      id: 'aqua-fitness',
      sourceCode: 'C',
      title: 'C. AQUA ZUMBA & AQUATIC FITNESS',
      shortTitle: 'Aqua Zumba & Aquatic Fitness',
      subtitleTagline: 'Feel the Beat. Move with the Water.',
      discoverySummary: 'Group fitness and water-based movement sessions.',
      descriptionParagraphs: [
        'Take your fitness routine in a refreshing direction. Aqua Zumba brings music, movement and the energy of a group fitness session into the pool. Aquatic fitness offers an enjoyable way to get moving while experiencing the unique feel of exercising in water.',
        "SWIMORA's founders bring experience in aquatic fitness and were pioneers in introducing Aqua Zumba to the city. This passion continues in the vision to make water-based fitness more accessible and engaging.",
      ],
      learningFocusTitle: 'Depending on the session format, activities may include:',
      learningFocus: [
        'Aqua Zumba sessions.',
        'Instructor-led aquatic movement and fitness.',
        'Group-based fitness experiences in water.',
        'Special sessions or programmes announced by SWIMORA.',
      ],
      audience:
        'People interested in group fitness and water-based movement. Please enquire about suitability, session format and availability.',
      ctaLabel: 'ENQUIRE ABOUT AQUA FITNESS',
      enquiryProgrammeId: 'aquatic-fitness',
      additionalEnquiryOptions: [
        { enquiryProgrammeId: 'aqua-zumba', label: 'ENQUIRE ABOUT AQUA ZUMBA' },
      ],
      pillarId: 'move',
      image: '/images/aqua-fitness.jpg',
      imageAlt: 'Group aquatic fitness class (illustrative photograph)',
      amountInr: null,
      currency: 'INR',
      feeUnit: null,
      feeStatus: 'unconfirmed',
    },
    {
      id: 'beyond-the-basics',
      sourceCode: 'D',
      title: 'D. BEYOND THE BASICS — Advanced & Competitive Swimming',
      shortTitle: 'Beyond the Basics',
      subtitleTagline: 'Train with Purpose. Aim Higher.',
      discoverySummary: 'Intermediate and advanced swimmers, subject to coach assessment.',
      descriptionParagraphs: [
        'For swimmers who have developed foundational skills and want to take their swimming further, advanced coaching can focus on technique, efficiency, endurance and performance development.',
        'The programme is intended for swimmers with prior swimming ability. The appropriate training pathway, entry level and session structure should be discussed with the coaching team.',
      ],
      learningFocusTitle: 'Potential areas of focus, depending on the programme offered:',
      learningFocus: [
        'Stroke refinement and swimming technique.',
        'Efficiency, coordination and pacing.',
        'Endurance and conditioning in the water.',
        'Preparation towards personal performance goals.',
        'Guidance for swimmers interested in competitive development.',
      ],
      audience: 'Intermediate and advanced swimmers, subject to coach assessment and programme availability.',
      requiresCoachAssessment: true,
      ctaLabel: 'DISCUSS ADVANCED TRAINING',
      enquiryProgrammeId: 'beyond-the-basics',
      pillarId: 'train',
      image: '/images/competitive-dive.jpg',
      imageAlt: 'Competitive swimmer dive start (illustrative photograph)',
      amountInr: null,
      currency: 'INR',
      feeUnit: null,
      feeStatus: 'unconfirmed',
    },
    {
      id: 'swim-together',
      sourceCode: 'E',
      title: "E. SWIM TOGETHER — Couples' Sessions",
      shortTitle: 'Swim Together',
      subtitleTagline: 'A Shared Experience, One Stroke at a Time.',
      discoverySummary: 'Partners looking to learn or practise swimming together.',
      descriptionParagraphs: [
        "Learning and staying active can be even more enjoyable when shared. Couples' sessions can be arranged for partners who would like to learn together, practise together or make swimming part of a shared routine.",
        "Sessions are subject to availability and may be planned according to the participants' swimming abilities and goals.",
      ],
      ctaLabel: "ENQUIRE ABOUT COUPLES' SESSIONS",
      enquiryProgrammeId: 'swim-together',
      pillarId: 'connect',
      image: '/images/facility-lap-pool.jpg',
      imageAlt: 'Indoor swimming pool lanes (illustrative photograph)',
      amountInr: null,
      currency: 'INR',
      feeUnit: null,
      feeStatus: 'unconfirmed',
    },
    {
      id: 'family-splash',
      sourceCode: 'F',
      title: 'F. FAMILY SPLASH — Family Swimming',
      shortTitle: 'Family Splash',
      subtitleTagline: 'Make Time for a Little More Togetherness.',
      discoverySummary: 'Family-oriented swimming options arranged around participating members.',
      descriptionParagraphs: [
        'The pool can be a place to share time, learn new skills and enjoy being active together. SWIMORA aims to offer family-oriented swimming options that can be arranged around the needs of participating family members.',
        'Please enquire about suitable sessions, supervision requirements, age eligibility and availability.',
      ],
      ctaLabel: 'ENQUIRE ABOUT FAMILY SESSIONS',
      enquiryProgrammeId: 'family-splash',
      pillarId: 'connect',
      image: '/images/hero-pool.jpg',
      imageAlt: 'Swimming pool space (illustrative photograph)',
      amountInr: null,
      currency: 'INR',
      feeUnit: null,
      feeStatus: 'unconfirmed',
    },
    {
      id: 'recreational-swimming',
      sourceCode: 'G',
      title: 'G. RECREATIONAL SWIMMING',
      shortTitle: 'Recreational Swimming',
      subtitleTagline: 'Sometimes, the Best Plan Is Simply to Swim.',
      discoverySummary: 'Enjoy the water, take a break from routine and swim.',
      descriptionParagraphs: [
        'Not every visit to the pool needs a lesson or a training goal. Recreational swimming offers people an opportunity to enjoy the water, take a break from routine and make time for an activity they love.',
        'Ask our team about recreational swimming access, available time slots, entry arrangements and applicable rules.',
      ],
      ctaLabel: 'ENQUIRE ABOUT POOL ACCESS',
      enquiryProgrammeId: 'recreational-swimming',
      pillarId: 'unwind',
      image: '/images/evening-pool.jpg',
      imageAlt: 'Evening swimming pool (illustrative photograph)',
      amountInr: null,
      currency: 'INR',
      feeUnit: null,
      feeStatus: 'unconfirmed',
    },
  ] as SwimmingProgramme[],

  coaching: {
    eyebrow: 'COACHING & LEARNING ENVIRONMENT',
    heading: 'The Right Guidance for Every Stage.',
    introParagraphs: [
      'Good coaching begins with understanding the swimmer. A first-time learner may need individual reassurance, while someone refining their technique may benefit from focused feedback and regular practice.',
      'SWIMORA plans to offer different coaching formats to suit different learning needs and preferences. The final format and coach-to-swimmer ratio will depend on the programme, learner level and availability.',
    ],
    subheading: 'Choose Your Coaching Format',
    formats: [
      {
        id: 'personal-1-1',
        title: 'PERSONAL COACHING — 1:1',
        tagline: 'One swimmer. Focused individual guidance.',
        description:
          'A one-to-one format for learners who prefer individual attention and a coaching plan centred on their current ability and goals.',
        enquiryCoachingFormat: 'Individual',
      },
      {
        id: 'small-group-3-1',
        title: 'SMALL-GROUP COACHING — 3:1',
        tagline: 'A small group. More room for focused guidance.',
        description:
          'A small-group format that allows learners to practise alongside others while receiving closer coaching attention.',
        enquiryCoachingFormat: 'Small group',
      },
      {
        id: 'group-7-1',
        title: 'GROUP COACHING — 7:1',
        tagline: 'Learn together. Progress together.',
        description:
          'A group format for learners who enjoy a shared learning environment and structured group practice.',
        enquiryCoachingFormat: 'Group',
      },
      {
        id: 'couples-family',
        title: 'COUPLES & FAMILY ARRANGEMENTS',
        description:
          'Specially arranged sessions may be available for couples and families, depending on participant needs, scheduling and availability.',
        enquiryCoachingFormat: 'Need guidance',
        enquiryProgrammeId: 'family-splash',
      },
    ] as CoachingFormatOption[],
    environmentHeading: 'A Learning Environment That Welcomes You',
    environmentText:
      'Whether you are new to swimming or already comfortable in the water, we want your time at SWIMORA to be encouraging and purposeful. Our aim is to support learners with clear instruction, realistic progression and respect for individual goals.',
  },

  whySwimora: {
    eyebrow: 'WHY SWIMORA?',
    heading: 'A Different Reason for Every Swimmer.',
    intro:
      'Choosing where to swim is about finding a place that understands what you want from the water. At SWIMORA, the vision is to bring swimming education, aquatic fitness and recreation together — so people with different goals can find an experience that suits them.',
    reasons: [
      {
        title: 'Experience shaped by people',
        description:
          'Our founders bring hands-on experience training children, women and men across the city, along with a background in swimming and aquatic fitness.',
      },
      {
        title: 'More than swimming lessons',
        description:
          'The SWIMORA vision brings together learning, coaching, Aqua Zumba, aquatic fitness and recreational swimming.',
      },
      {
        title: 'Options for different abilities',
        description:
          'From first-time learners to swimmers looking to improve, programmes are intended to support different stages of the swimming journey.',
      },
      {
        title: 'Different ways to be coached',
        description:
          'Individual, small-group and group coaching formats are planned, subject to programme suitability and availability.',
      },
      {
        title: 'A place for different goals',
        description:
          'Learn a life skill, work on your technique, enjoy a fitness session, share time with family or simply enjoy swimming.',
      },
    ],
  },

  schedule: {
    eyebrow: 'TIMINGS & SCHEDULES',
    heading: 'Make Time for the Water.',
    intro:
      'A routine is easier to build when it fits your day. SWIMORA plans to offer morning and evening sessions across selected programmes, with batch allocations based on age group, swimming ability, coaching format and availability.',
    subheading: 'Indicative session windows',
    disclaimerNote:
      'These are indicative time windows taken from the preliminary schedule shared. Final timings, programme allocation, age-group batches and availability must be confirmed by the SWIMORA team.',
    privateCoachingNote: 'Private coaching: By prior arrangement, subject to coach availability.',
    ctaLabel: 'CHECK BATCH AVAILABILITY',
    windows: [
      {
        id: 'morning-6-7',
        sessionGroup: 'Morning',
        timeLabel: '6:00 AM – 7:00 AM',
        timezone: 'Asia/Kolkata',
        selectableSessions: ['Morning'],
        status: 'draft',
      },
      {
        id: 'morning-7-8',
        sessionGroup: 'Morning',
        timeLabel: '7:00 AM – 8:00 AM',
        timezone: 'Asia/Kolkata',
        selectableSessions: ['Morning'],
        status: 'draft',
      },
      {
        id: 'afternoon-evening-3-4',
        sessionGroup: 'Afternoon / Evening',
        timeLabel: '3:00 PM – 4:00 PM',
        timezone: 'Asia/Kolkata',
        selectableSessions: ['Afternoon', 'Evening'],
        status: 'draft',
      },
      {
        id: 'afternoon-evening-4-5',
        sessionGroup: 'Afternoon / Evening',
        timeLabel: '4:00 PM – 5:00 PM',
        timezone: 'Asia/Kolkata',
        selectableSessions: ['Afternoon', 'Evening'],
        status: 'draft',
      },
      {
        id: 'evening-5-6',
        sessionGroup: 'Evening',
        timeLabel: '5:00 PM – 6:00 PM',
        timezone: 'Asia/Kolkata',
        selectableSessions: ['Evening'],
        status: 'draft',
      },
      {
        id: 'evening-6-7',
        sessionGroup: 'Evening',
        timeLabel: '6:00 PM – 7:00 PM',
        timezone: 'Asia/Kolkata',
        selectableSessions: ['Evening'],
        status: 'draft',
      },
    ] as ScheduleWindow[],
  },

  fees: {
    eyebrow: 'FEES & ENROLMENT',
    heading: 'Find the Programme That Fits.',
    intro:
      'The right programme depends on your age, swimming ability, goals and preferred coaching format. Contact the SWIMORA team to understand the available options, batch timings and current fees.',
    ctaLabel: 'ASK ABOUT FEES & ADMISSIONS',
  },

  contactCopy: {
    eyebrow: 'CONTACT & ADMISSIONS',
    heading: "Let's Get You Started.",
    intro:
      'Have a question about swimming lessons, Aqua Zumba, aquatic fitness or recreational swimming? Not sure which programme is right for you or your child? Get in touch with our team. We will help you understand the available options and the next steps.',
    contactHeading: 'Contact SWIMORA',
    formHeading: "Tell Us What You're Looking For.",
    formIntro: 'Share a few details and our team will help you find the right SWIMORA programme.',
    submitLabel: 'SEND ENQUIRY',
    successMessage: 'Thanks for your enquiry. Our team will contact you about availability.',
    privacyNote: 'Your details will be used by the SWIMORA team to respond to your enquiry.',
    finalCtaHeading: 'Whatever Brings You to the Water, Begin Here.',
    finalCtaBody:
      'A skill to learn. A goal to reach. A new way to move. Time to share. Or a moment to unwind. Discover the possibilities waiting at SWIMORA.',
    finalCtaSignature: 'SWIMORA — WHERE WATER MEETS POSSIBILITY.',
  },

  gallery: [
    {
      id: 'gal-underwater',
      title: 'Underwater dive',
      image: '/images/hero-poster.png',
      alt: 'Underwater swimmer diving into clear sunlit pool water (illustrative photograph)',
      caption: 'Illustrative swimming photography.',
    },
    {
      id: 'gal-kids',
      title: "Children's swimming",
      image: '/images/kids-lesson.jpg',
      alt: 'Young learner practising with an instructor (illustrative photograph)',
      caption: 'Illustrative swimming photography.',
    },
    {
      id: 'gal-freestyle',
      title: 'Stroke practice',
      image: '/images/swimmer-freestyle.jpg',
      alt: 'Swimmer performing freestyle stroke (illustrative photograph)',
      caption: 'Illustrative swimming photography.',
    },
    {
      id: 'gal-aqua-fitness',
      title: 'Aquatic fitness',
      image: '/images/aqua-fitness.jpg',
      alt: 'Group aquatic fitness session (illustrative photograph)',
      caption: 'Illustrative swimming photography.',
    },
    {
      id: 'gal-dive',
      title: 'Advanced training',
      image: '/images/competitive-dive.jpg',
      alt: 'Swimmer launching from a starting block (illustrative photograph)',
      caption: 'Illustrative swimming photography.',
    },
    {
      id: 'gal-evening',
      title: 'Recreational swimming',
      image: '/images/evening-pool.jpg',
      alt: 'Illuminated swimming pool at dusk (illustrative photograph)',
      caption: 'Illustrative swimming photography.',
    },
  ] as GalleryPhoto[],
};

export const TEST_MODE_APPROVED_INR_PLAN: ApprovedInrPlanFixture = {
  id: 'test-adult-monthly',
  programmeId: 'the-first-stroke',
  name: 'The First Stroke — Confirmed Monthly Plan (Test Mode)',
  amountInr: 4500,
  currency: 'INR',
  unit: 'per month',
  status: 'confirmed',
  terms: [
    'Test-mode verified INR fixture used solely to verify checkout currency and amount consistency.',
    'Not a live Swimora fee or public offer.',
  ],
};

export function getPublicScheduleWindows(
  windows: ScheduleWindow[],
  options: { previewDrafts: boolean }
): ScheduleWindow[] {
  if (options.previewDrafts) {
    return windows;
  }
  return windows.filter((w) => w.status === 'approved');
}

export function buildWhatsAppLink(customMessage?: string): string | null {
  const wa = SWIMORA_CONFIG.contact.whatsapp;
  if (!wa.verified || !wa.value?.numberDigits) {
    return null;
  }
  const digits = wa.value.numberDigits.replace(/[^0-9]/g, '');
  if (!digits) return null;
  const message = customMessage || wa.value.defaultMessage;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
