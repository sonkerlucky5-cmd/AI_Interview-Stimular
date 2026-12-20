// ═════════════════════════════════════════════════════
// MOCK DATA FOR INTERVIEW AI APPLICATION
// ═════════════════════════════════════════════════════

export const faqItems = [
  {
    q: "How does the AI evaluate my interview responses?",
    a: "Our evaluator uses industry-calibrated engineering rubrics across 5 dimensions: Technical Accuracy, System Depth, Reasoning Structure, Trade-off Analysis, and Communication Clarity. You receive constructive score breakdowns and benchmark model responses after each answer.",
  },
  {
    q: "Is speech recognition supported in the interview room?",
    a: "Yes! You can speak your answers directly using browser WebSpeech dictation (and listen to questions via browser read-aloud). Your browser transcribes speech directly into the answer box, and zero raw audio files are stored on our servers.",
  },
  {
    q: "Can I attach my resume or target job description?",
    a: "Absolutely. You can upload PDF or DOCX resumes and target job listings. Our parser analyzes skill overlap, identifies experience gaps, and tailors the interview questions to match your exact target role.",
  },
  {
    q: "What difficulty levels and engineering tracks are covered?",
    a: "We support Junior, Mid-Level, Senior, and Staff/Lead tracks across Full Stack, Frontend (React), Backend (Node.js/Go), System Architecture, Cloud/DevOps, and Behavioral rounds.",
  },
  {
    q: "How does the personalized learning roadmap work?",
    a: "After each interview session or resume analysis, the platform detects skill gaps and synthesizes a staged study roadmap with daily time budgets and vetted documentation links.",
  },
];

export const features = [
  {
    icon: "🎙️",
    title: "AI Mock Interviews",
    description: "Contextual mock interviews with adaptive follow-up questions, role-calibrated difficulty, and optional browser voice dictation.",
    tag: "Core Simulator",
  },
  {
    icon: "💻",
    title: "DSA Coding Lab",
    description: "In-browser JavaScript and Python code editor with automated stdin/stdout test validation, submission history, and complexity analysis (Coming soon).",
    tag: "Coding Arena",
  },
  {
    icon: "📄",
    title: "Resume Intelligence",
    description: "ATS keyword matching, skill extraction, and interview scenarios calibrated to your uploaded resume and job descriptions.",
    tag: "ATS & Context",
  },
  {
    icon: "📈",
    title: "Competency Radar & Analytics",
    description: "Granular rubric breakdowns across technical depth, system architecture, and communication clarity.",
    tag: "Deep Insights",
  },
];

export const howItWorksSteps = [
  {
    step: "01",
    title: "1. Practice",
    desc: "Select your target role, seniority level, and company benchmark to launch an adaptive AI simulation round.",
    badge: "Adaptive Rounds",
  },
  {
    step: "02",
    title: "2. Analyze",
    desc: "Review multi-dimensional rubric scoring, detailed answer feedback, reference responses, and DSA test results.",
    badge: "Structured Feedback",
  },
  {
    step: "03",
    title: "3. Improve",
    desc: "Follow auto-generated drill roadmaps to systematically close skill gaps before your actual hiring loop.",
    badge: "Targeted Roadmaps",
  },
];

export const pricingPlans = [
  {
    id: "free",
    name: "Free Starter",
    price: "$0",
    period: "forever",
    description: "Start practicing AI mock interviews, DSA coding challenges, and ATS resume building.",
    features: [
      "2 AI Mock Interviews / month",
      "Up to 3 Questions per Session",
      "50 Curated DSA Problems",
      "3 Resume Uploads / month & 2 Builder Docs",
      "10 AI Resume Improves / mo & 5-Dimension Rubric",
    ],
    cta: "Start Free",
    popular: false,
  },
  {
    id: "pro",
    name: "Pro Engineer (Coming soon)",
    price: "$19",
    period: "per month",
    description: "Higher quotas and expanded preparation tools (online billing coming soon).",
    features: [
      "Unlimited AI Mock Interviews (Coming soon)",
      "Up to 10 Questions per Session (Coming soon)",
      "50 Curated DSA Problems (Expanded bank Coming soon)",
      "25 Resume Builder Docs & 200 AI Improves / mo (Coming soon)",
      "Voice Analytics & System Design Mode (Coming soon)",
    ],
    cta: "Start Free for Now",
    popular: true,
  },
  {
    id: "team",
    name: "Team & University (Coming soon)",
    price: "$49",
    period: "per seat / mo",
    description: "For bootcamps, university cohorts, and engineering teams training talent (coming soon).",
    features: [
      "Cohort Performance Analytics (Coming soon)",
      "Custom Question Bank Creation (Coming soon)",
      "Dedicated Mentor Review Portal (Coming soon)",
      "Priority API Processing (Coming soon)",
    ],
    cta: "Create Free Account",
    popular: false,
  },
];
