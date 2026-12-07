export interface ArxivCategoryOption {
  code: string;
  label: string;
  group:
    | 'AI, LLMs & ML'
    | 'Systems, Security & Networks'
    | 'Vision & Robotics'
    | 'Theory & Math'
    | 'Physics & Bio';
}

export const ARXIV_CATEGORIES: ArxivCategoryOption[] = [
  // AI, LLMs & ML
  { code: 'cs.AI', label: 'Artificial Intelligence', group: 'AI, LLMs & ML' },
  { code: 'cs.CL', label: 'Computation and Language (NLP / LLMs)', group: 'AI, LLMs & ML' },
  { code: 'cs.LG', label: 'Machine Learning', group: 'AI, LLMs & ML' },
  { code: 'cs.IR', label: 'Information Retrieval & RAG', group: 'AI, LLMs & ML' },
  { code: 'cs.MA', label: 'Multiagent Systems', group: 'AI, LLMs & ML' },
  { code: 'cs.NE', label: 'Neural and Evolutionary Computing', group: 'AI, LLMs & ML' },
  { code: 'stat.ML', label: 'Machine Learning (Statistics)', group: 'AI, LLMs & ML' },
  { code: 'cs.HC', label: 'Human-Computer Interaction', group: 'AI, LLMs & ML' },

  // Systems, Security & Networks
  { code: 'cs.DC', label: 'Distributed, Parallel & Cluster Computing', group: 'Systems, Security & Networks' },
  { code: 'cs.OS', label: 'Operating Systems', group: 'Systems, Security & Networks' },
  { code: 'cs.CR', label: 'Cryptography and Security', group: 'Systems, Security & Networks' },
  { code: 'cs.NI', label: 'Networking and Internet Architecture', group: 'Systems, Security & Networks' },
  { code: 'cs.AR', label: 'Hardware Architecture', group: 'Systems, Security & Networks' },
  { code: 'cs.DB', label: 'Databases', group: 'Systems, Security & Networks' },
  { code: 'cs.SE', label: 'Software Engineering', group: 'Systems, Security & Networks' },
  { code: 'cs.PL', label: 'Programming Languages', group: 'Systems, Security & Networks' },
  { code: 'cs.PF', label: 'Performance', group: 'Systems, Security & Networks' },

  // Vision & Robotics
  { code: 'cs.CV', label: 'Computer Vision and Pattern Recognition', group: 'Vision & Robotics' },
  { code: 'cs.RO', label: 'Robotics', group: 'Vision & Robotics' },
  { code: 'cs.SD', label: 'Sound & Audio', group: 'Vision & Robotics' },
  { code: 'eess.AS', label: 'Audio and Speech Processing', group: 'Vision & Robotics' },

  // Theory & Math
  { code: 'cs.DS', label: 'Data Structures and Algorithms', group: 'Theory & Math' },
  { code: 'cs.CC', label: 'Computational Complexity', group: 'Theory & Math' },
  { code: 'cs.LO', label: 'Logic in Computer Science', group: 'Theory & Math' },
  { code: 'math.OC', label: 'Optimization and Control', group: 'Theory & Math' },
  { code: 'math.PR', label: 'Probability', group: 'Theory & Math' },

  // Physics & Bio
  { code: 'quant-ph', label: 'Quantum Physics', group: 'Physics & Bio' },
  { code: 'q-bio.QM', label: 'Quantitative Methods (Bio)', group: 'Physics & Bio' },
  { code: 'q-bio.NC', label: 'Neurons and Cognition', group: 'Physics & Bio' },
];

export const ARXIV_CATEGORY_GROUPS: ArxivCategoryOption['group'][] = [
  'AI, LLMs & ML',
  'Systems, Security & Networks',
  'Vision & Robotics',
  'Theory & Math',
  'Physics & Bio',
];

export function getCategoryLabel(code: string): string {
  return ARXIV_CATEGORIES.find((c) => c.code === code)?.label ?? code;
}
