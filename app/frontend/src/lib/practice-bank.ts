/** 翻译练习内置题库（S3 · 蓝图 §6.3：30~50 句，按方向/难度分类；AI 换题失败时回退） */
export type PracticeDirection = "zh2en" | "en2zh";
export type PracticeDifficulty = "cet4" | "cet6" | "ky";

export interface BankQuestion {
  id: string;
  direction: PracticeDirection;
  difficulty: PracticeDifficulty;
  /** 原文（zh2en 为中文；en2zh 为英文） */
  source: string;
  /** 参考译文 */
  reference: string;
  keyPoints: string[];
}

export const PRACTICE_BANK: BankQuestion[] = [
  // ── 中→英 · 四级 ──
  { id: "z4-1", direction: "zh2en", difficulty: "cet4", source: "越来越多的人开始关注环境保护。", reference: "More and more people are beginning to pay attention to environmental protection.", keyPoints: ["more and more people", "pay attention to", "environmental protection"] },
  { id: "z4-2", direction: "zh2en", difficulty: "cet4", source: "阅读是我们获取知识的重要途径。", reference: "Reading is an important way for us to acquire knowledge.", keyPoints: ["an important way", "acquire knowledge"] },
  { id: "z4-3", direction: "zh2en", difficulty: "cet4", source: "他每天花两个小时练习英语口语。", reference: "He spends two hours practising spoken English every day.", keyPoints: ["spend ... practising", "spoken English"] },
  { id: "z4-4", direction: "zh2en", difficulty: "cet4", source: "良好的饮食习惯对我们的健康很重要。", reference: "Good eating habits are very important to our health.", keyPoints: ["eating habits", "be important to"] },
  { id: "z4-5", direction: "zh2en", difficulty: "cet4", source: "互联网使人们的生活更加方便。", reference: "The Internet has made people's lives more convenient.", keyPoints: ["make ... more convenient", "the Internet"] },
  { id: "z4-6", direction: "zh2en", difficulty: "cet4", source: "我们应该充分利用课余时间。", reference: "We should make full use of our spare time.", keyPoints: ["make full use of", "spare time"] },
  { id: "z4-7", direction: "zh2en", difficulty: "cet4", source: "这次比赛让我学到了很多。", reference: "This competition taught me a lot.", keyPoints: ["competition", "teach sb. a lot"] },
  { id: "z4-8", direction: "zh2en", difficulty: "cet4", source: "共享单车为城市出行提供了新选择。", reference: "Bike sharing provides a new choice for city travel.", keyPoints: ["bike sharing", "provide ... for"] },
  // ── 中→英 · 六级 ──
  { id: "z6-1", direction: "zh2en", difficulty: "cet6", source: "随着科技的发展，人们的生活方式发生了巨大变化。", reference: "With the development of technology, people's ways of life have changed dramatically.", keyPoints: ["with the development of", "change dramatically"] },
  { id: "z6-2", direction: "zh2en", difficulty: "cet6", source: "政府应当采取有效措施改善空气污染问题。", reference: "The government should take effective measures to improve air pollution.", keyPoints: ["take effective measures", "air pollution"] },
  { id: "z6-3", direction: "zh2en", difficulty: "cet6", source: "如今很多大学生热衷于参加社会实践活动。", reference: "Nowadays many college students are keen on taking part in social practice.", keyPoints: ["be keen on", "take part in"] },
  { id: "z6-4", direction: "zh2en", difficulty: "cet6", source: "人工智能正在改变我们的工作和学习方式。", reference: "Artificial intelligence is changing the way we work and learn.", keyPoints: ["artificial intelligence", "the way we work and learn"] },
  { id: "z6-5", direction: "zh2en", difficulty: "cet6", source: "只有通过不断努力，我们才能实现自己的梦想。", reference: "Only through constant efforts can we realize our dreams.", keyPoints: ["only through ... can we", "realize one's dream"] },
  { id: "z6-6", direction: "zh2en", difficulty: "cet6", source: "面对压力时，保持积极的心态非常重要。", reference: "When facing pressure, it is very important to keep a positive attitude.", keyPoints: ["when facing", "keep a positive attitude"] },
  { id: "z6-7", direction: "zh2en", difficulty: "cet6", source: "良好的教育能帮助人们摆脱贫困。", reference: "Good education can help people get rid of poverty.", keyPoints: ["get rid of", "poverty"] },
  { id: "z6-8", direction: "zh2en", difficulty: "cet6", source: "这座城市以其悠久的历史和丰富的文化而闻名。", reference: "The city is famous for its long history and rich culture.", keyPoints: ["be famous for", "long history", "rich culture"] },
  // ── 中→英 · 考研 ──
  { id: "zk-1", direction: "zh2en", difficulty: "ky", source: "学术界普遍认为，创新能力的培养应从基础教育抓起。", reference: "It is widely acknowledged in academic circles that the cultivation of creativity should start from basic education.", keyPoints: ["it is widely acknowledged that", "cultivation of creativity", "start from"] },
  { id: "zk-2", direction: "zh2en", difficulty: "ky", source: "随着全球化的深入，跨文化交流变得越来越频繁。", reference: "With the deepening of globalization, cross-cultural communication has become increasingly frequent.", keyPoints: ["the deepening of globalization", "cross-cultural communication", "increasingly frequent"] },
  { id: "zk-3", direction: "zh2en", difficulty: "ky", source: "研究表明，适度运动有助于缓解心理压力。", reference: "Studies show that moderate exercise helps relieve psychological stress.", keyPoints: ["studies show that", "moderate exercise", "relieve stress"] },
  { id: "zk-4", direction: "zh2en", difficulty: "ky", source: "如何在效率与公平之间取得平衡，是政策制定者面临的难题。", reference: "How to strike a balance between efficiency and fairness is a challenge facing policymakers.", keyPoints: ["strike a balance between", "policymakers", "face a challenge"] },
  { id: "zk-5", direction: "zh2en", difficulty: "ky", source: "媒体在引导公众舆论方面发挥着不可替代的作用。", reference: "The media play an irreplaceable role in guiding public opinion.", keyPoints: ["play an irreplaceable role", "public opinion", "guide"] },
  { id: "zk-6", direction: "zh2en", difficulty: "ky", source: "文化遗产的保护需要政府与公众的共同努力。", reference: "The protection of cultural heritage requires joint efforts of the government and the public.", keyPoints: ["cultural heritage", "joint efforts"] },
  { id: "zk-7", direction: "zh2en", difficulty: "ky", source: "经济全球化既带来机遇，也带来挑战。", reference: "Economic globalization brings both opportunities and challenges.", keyPoints: ["economic globalization", "both ... and"] },
  { id: "zk-8", direction: "zh2en", difficulty: "ky", source: "终身学习已成为现代社会的基本要求。", reference: "Lifelong learning has become a basic requirement of modern society.", keyPoints: ["lifelong learning", "basic requirement"] },
  // ── 英→中 · 四级 ──
  { id: "e4-1", direction: "en2zh", difficulty: "cet4", source: "Reading books helps us broaden our horizons.", reference: "读书能帮助我们开阔眼界。", keyPoints: ["broaden horizons"] },
  { id: "e4-2", direction: "en2zh", difficulty: "cet4", source: "He was late for class because of the heavy traffic.", reference: "由于交通拥堵，他上课迟到了。", keyPoints: ["because of", "heavy traffic"] },
  { id: "e4-3", direction: "en2zh", difficulty: "cet4", source: "It is important for students to develop good study habits.", reference: "对学生来说，养成良好的学习习惯很重要。", keyPoints: ["develop good habits", "it is important for"] },
  { id: "e4-4", direction: "en2zh", difficulty: "cet4", source: "We should protect wild animals and their living environment.", reference: "我们应该保护野生动物及其生存环境。", keyPoints: ["wild animals", "living environment"] },
  // ── 英→中 · 六级 ──
  { id: "e6-1", direction: "en2zh", difficulty: "cet6", source: "The rapid development of technology has changed the way people communicate.", reference: "科技的快速发展改变了人们交流的方式。", keyPoints: ["rapid development", "the way people communicate"] },
  { id: "e6-2", direction: "en2zh", difficulty: "cet6", source: "Despite the difficulties, they never gave up their dream.", reference: "尽管困难重重，他们从未放弃自己的梦想。", keyPoints: ["despite", "give up"] },
  { id: "e6-3", direction: "en2zh", difficulty: "cet6", source: "Many young people prefer online shopping to going to stores.", reference: "许多年轻人更喜欢网上购物，而不是去实体店。", keyPoints: ["prefer ... to", "online shopping"] },
  { id: "e6-4", direction: "en2zh", difficulty: "cet6", source: "Education is the key to improving people's living standards.", reference: "教育是提高人们生活水平的关键。", keyPoints: ["the key to", "living standards"] },
  // ── 英→中 · 考研 ──
  { id: "ek-1", direction: "en2zh", difficulty: "ky", source: "In recent years, more attention has been paid to the sustainable development of cities.", reference: "近年来，人们越来越关注城市的可持续发展。", keyPoints: ["pay attention to", "sustainable development"] },
  { id: "ek-2", direction: "en2zh", difficulty: "ky", source: "The study suggests that early intervention can significantly improve learning outcomes.", reference: "研究表明，早期干预能显著改善学习效果。", keyPoints: ["early intervention", "learning outcomes"] },
  { id: "ek-3", direction: "en2zh", difficulty: "ky", source: "It is essential to balance economic growth with environmental protection.", reference: "在经济增长与环境保护之间取得平衡至关重要。", keyPoints: ["balance ... with", "environmental protection"] },
  { id: "ek-4", direction: "en2zh", difficulty: "ky", source: "Public awareness of mental health has gradually increased over the past decade.", reference: "过去十年间，公众对心理健康的意识逐渐增强。", keyPoints: ["public awareness", "over the past decade"] },
];

export function bankFor(direction: PracticeDirection, difficulty: PracticeDifficulty): BankQuestion[] {
  return PRACTICE_BANK.filter((q) => q.direction === direction && q.difficulty === difficulty);
}
