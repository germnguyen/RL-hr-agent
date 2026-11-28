import mongoose from 'mongoose';

const personalSchema = new mongoose.Schema(
  {
    fullName: { type: String, trim: true },
    email: { type: String, trim: true },
    phone: { type: String, trim: true },
    avatar: { type: String, trim: true },
    cvLink: { type: String, trim: true },
    githubLink: { type: String, trim: true },
    socialLinks: { type: Object },
  },
  { _id: false },
);

const educationSchema = new mongoose.Schema(
  {
    school: { type: String, trim: true },
    degree: { type: String, trim: true },
    major: { type: String, trim: true },
    gpa: { type: String, trim: true },
    period: { type: String, trim: true },
  },
  { _id: false },
);

const experienceSchema = new mongoose.Schema(
  {
    company: { type: String, trim: true },
    position: { type: String, trim: true },
    duration: { type: String, trim: true },
    description: { type: String, trim: true },
    techStack: [{ type: String, trim: true }],
  },
  { _id: false },
);

const projectSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true },
    description: { type: String, trim: true },
    techStack: [{ type: String, trim: true }],
    projectLink: { type: String, trim: true },
  },
  { _id: false },
);

const rlRecommendationSchema = new mongoose.Schema(
  {
    action: { type: Number },
    actionLabel: { type: String, enum: ['REJECT', 'ACCEPT', 'HOLD'] },
    score: { type: Number, min: 0, max: 100 },
    qValues: {
      reject: { type: Number },
      accept: { type: Number },
      hold: { type: Number },
    },
    stateVector: [{ type: Number }],
    quotaContext: {
      budgetK: { type: Number },
      kRemain: { type: Number },
      totalCandidates: { type: Number },
    },
    reasoning: { type: String, trim: true },
    humanFeedback: {
      isAgree: { type: Boolean },
      humanAction: { type: Number },
      humanActionLabel: { type: String },
      updatedAt: { type: Date },
    },
    evaluatedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const candidateSchema = new mongoose.Schema(
  {
    jobID: { type: mongoose.Schema.Types.ObjectId, ref: 'Job' },
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    status: {
      type: String,
      enum: ["applied", "screening", "interview", "offer"],
      default: "applied"
    },
    verificationStatus: {
      type: String,
      enum: ["unverified", "verified", "risky"],
      default: "unverified"
    },
    objective: { type: String, trim: true },
    fullTextContent: { type: String, trim: true },
    isVerify: {
      type: Boolean,
      default: false,
    },
    personal: personalSchema,
    educations: [educationSchema],
    experiences: [experienceSchema],
    projects: [projectSchema],
    rlRecommendation: { type: rlRecommendationSchema, default: null },
  },
  { timestamps: true },
);

candidateSchema.index({
  jobID: 1
})

const Candidate = mongoose.model('Candidate', candidateSchema);

export default Candidate;
