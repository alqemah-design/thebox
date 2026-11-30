// Tests only (ALLOW_TEST_HOOKS=1 and TEST_AI=mock): a stand-in for the Workers AI binding that
// answers the football helper with known players, in the chat-completions shape real models use.
import type { WorkersAi } from './footballAi';

const reply = (value: unknown) => ({ choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(value) }, finish_reason: 'stop' }] });

const SUGGEST = {
  saudi: [
    // Already in the game (dropped by the server).
    { name: 'سالم الدوسري', nation: 'sa', position: 'wing', active: true, why: 'قائد الأخضر' },
    { name: 'مصعب الجوير', nation: 'sa', position: 'mid', active: true, why: 'موهبة الوسط' },
    { name: 'مروان الصحفي', nation: 'sa', position: 'fw', active: true, why: 'محترف في أوروبا' },
    // Not Saudi, and a repeat (dropped).
    { name: 'محمد صلاح', nation: 'eg', position: 'wing', active: true, why: 'نجم مصر' },
    { name: 'مصعب الجوير', nation: 'sa', position: 'mid', active: true, why: 'مكرر' },
    { name: 'يوسف الثنيان', nation: 'sa', position: 'mid', active: false, why: 'أسطورة الهلال' },
  ],
  world: [{ name: 'فيكتور جيوكيريس', nation: 'se', position: 'fw', active: true, why: 'هداف' }],
  arab: [{ name: 'بلال الخنوس', nation: 'ma', position: 'mid', active: true, why: 'وسط المغرب' }],
};

const none = { found: false, name: '', aliases: [], born: 0, nation: 'sa', positions: [], foot: 'unknown', retired_year: 0, coach: false, current_club: '', current_league: 'none', clubs: [], awards: [], world_cup: false, confidence: 'low', notes: 'لا أعرفه' };

// Test data only (shapes the AI may answer with), not checked facts.
const FACTS: Record<string, unknown> = {
  'مصعب الجوير': {
    found: true, name: 'مصعب الجوير', aliases: ['الجوير', 'مصعب'], born: 2003, nation: 'sa', positions: ['mid'], foot: 'R',
    retired_year: 0, coach: false, current_club: 'الشباب', current_league: 'sau',
    clubs: [{ club: 'al_hilal', league: 'sau' }, { club: 'الشباب', league: 'sau' }],
    awards: ['league'], world_cup: false, confidence: 'high', notes: '',
  },
  'مروان الصحفي': {
    found: true, name: 'مروان الصحفي', aliases: ['الصحفي'], born: 2004, nation: 'sa', positions: ['fw', 'wing'], foot: 'R',
    retired_year: 0, coach: false, current_club: 'بيرشوت', current_league: 'other',
    clubs: [{ club: 'الاتحاد', league: 'sau' }, { club: 'بيرشوت', league: 'other' }],
    awards: [], world_cup: false, confidence: 'medium', notes: 'انتقل إلى أوروبا مؤخراً',
  },
  'يوسف الثنيان': {
    found: true, name: 'يوسف الثنيان', aliases: ['الثنيان'], born: 1963, nation: 'sa', positions: ['mid', 'fw'], foot: 'R',
    retired_year: 2000, coach: false, current_club: '', current_league: 'none',
    clubs: [{ club: 'الهلال', league: 'sau' }],
    awards: ['league', 'asian_cup'], world_cup: true, confidence: 'medium', notes: 'تأكد من سنة الاعتزال',
  },
  // Answers with the name of a player already in the game.
  'سالم': {
    found: true, name: 'سالم الدوسري', aliases: ['التورنيدو'], born: 1991, nation: 'sa', positions: ['wing', 'fw'], foot: 'R',
    retired_year: 0, coach: false, current_club: 'al_hilal', current_league: 'sau',
    clubs: [{ club: 'al_hilal', league: 'sau' }, { club: 'villarreal', league: 'esp' }],
    awards: ['league', 'acl'], world_cup: true, confidence: 'high', notes: '',
  },
};

export const mockWorkersAi: WorkersAi = {
  async run(_model, inputs) {
    const messages = (inputs.messages ?? []) as { content: string }[];
    const text = messages.map((m) => m.content).join('\n');
    if (text.includes('«عطل»')) throw new Error('mock failure');
    if (/^Suggest \d+ footballers/m.test(text)) {
      const group = text.includes('Saudi players') ? 'saudi' : text.includes('Arab players') ? 'arab' : 'world';
      return reply({ players: SUGGEST[group] });
    }
    const name = /footballer «([^»]+)»/.exec(text)?.[1] ?? '';
    return reply(FACTS[name] ?? { ...none, name });
  },
};
