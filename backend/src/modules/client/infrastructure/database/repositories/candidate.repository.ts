import mongoose from 'mongoose';
import Candidate from '../models/candidate.model';
import { CandidateEntity } from '../../../domain/candidate/candidate.entity';
import type {
  IBatchScreeningFilter,
  ICandidateReadRepo,
  ICandidateWriteRepo,
  ICanidateWithScore,
  IStatus,
} from '../../../application/ports/repositories/candidate.interface';
import type { IJobCandidateContextDoc } from '../../../application/ports/services/dqn-screening.service';
import type { IRlHumanFeedback, IRlRecommendation } from '../../../domain/candidate';

export class CandidateRepository implements ICandidateReadRepo, ICandidateWriteRepo {
  private mapToEntity(doc: any | null): CandidateEntity | null {
    if (!doc) return null;
    return new CandidateEntity({
      id: doc._id.toString(),
      jobID: doc.jobID?._id?.toString() ?? doc.jobID?.toString(),
      jobTitle: doc.jobID?.title ?? '',
      addedBy: doc.addedBy?.toString(),
      status: doc.status,
      verificationStatus: doc.verificationStatus,
      objective: doc.objective,
      fullTextContent: doc.fullTextContent,
      personal: doc.personal,
      educations: doc.educations,
      experiences: doc.experiences,
      projects: doc.projects,
      rlRecommendation: doc.rlRecommendation ?? null,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    });
  }

  public async create(candidate: CandidateEntity): Promise<CandidateEntity | null> {
    const { id, ...data } = candidate.getDetailProfile();
    const newCandidate = new Candidate(data);
    const savedCandidate = await newCandidate.save();
    return this.mapToEntity(savedCandidate);
  }

  public async getById(id: string): Promise<CandidateEntity | null> {
    const objectId = new mongoose.Types.ObjectId(id);
    const candidate = await Candidate.findOne({
      _id: objectId
    }).lean();
    return this.mapToEntity(candidate);
  }

  public async findByEmail(email: string): Promise<CandidateEntity | null> {
    const candidate = await Candidate.findOne({ "personal.email": email }).lean();
    return this.mapToEntity(candidate);
  }

  public async getCandidates(userID: string, jobID?: string): Promise<CandidateEntity[]> {
    const objectId = new mongoose.Types.ObjectId(userID);
    const filter: Record<string, unknown> = { addedBy: objectId };
    if (jobID) {
      if (!mongoose.Types.ObjectId.isValid(jobID)) {
        return [];
      }
      filter.jobID = new mongoose.Types.ObjectId(jobID);
    }

    const selectedFields = "jobID status isVerify createdAt updatedAt personal.fullName personal.email personal.phone personal.cvLink experiences projects rlRecommendation";
    const candidates = await Candidate.find(filter)
      .select(selectedFields)
      .populate('jobID', 'title')
      .sort({ createdAt: -1 })
      .lean();

    return candidates
      .map((doc) => this.mapToEntity(doc))
      .filter((entity) => entity !== null);
  }

  public async getCandidatesForBatchScreening(
    userID: string,
    filterInput: IBatchScreeningFilter
  ): Promise<CandidateEntity[]> {
    if (!mongoose.Types.ObjectId.isValid(userID)) {
      return [];
    }

    const filter: Record<string, unknown> = {
      addedBy: new mongoose.Types.ObjectId(userID),
    };

    if (filterInput.jobId) {
      if (!mongoose.Types.ObjectId.isValid(filterInput.jobId)) {
        return [];
      }
      filter.jobID = new mongoose.Types.ObjectId(filterInput.jobId);
    }

    if (filterInput.candidateIds && filterInput.candidateIds.length > 0) {
      const validIds = filterInput.candidateIds
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
        .map((id) => new mongoose.Types.ObjectId(id));
      if (validIds.length === 0) return [];
      filter._id = { $in: validIds };
    } else if (filterInput.onlyUnscored) {
      filter.$or = [
        { rlRecommendation: null },
        { 'rlRecommendation.actionLabel': { $exists: false } },
      ];
    }

    const docs = await Candidate.find(filter).lean();
    return docs
      .map((doc) => this.mapToEntity(doc))
      .filter((entity): entity is CandidateEntity => entity !== null);
  }

  public async getJobScreeningContextDocs(jobID: string): Promise<IJobCandidateContextDoc[]> {
    if (!mongoose.Types.ObjectId.isValid(jobID)) return [];
    return await Candidate.find({ jobID: new mongoose.Types.ObjectId(jobID) })
      .select('status rlRecommendation')
      .lean<IJobCandidateContextDoc[]>();
  }

  public async getCanidateByJob(jobID: string, userID?: string): Promise<ICanidateWithScore[]> {
    if (!mongoose.Types.ObjectId.isValid(jobID)) {
      return [];
    }

    const matchStage: Record<string, unknown> = {
      jobID: new mongoose.Types.ObjectId(jobID),
    };
    if (userID && mongoose.Types.ObjectId.isValid(userID)) {
      matchStage.addedBy = new mongoose.Types.ObjectId(userID);
    }

    const candidates = await Candidate.aggregate([
      {
        $match: matchStage
      },
      {
        $lookup: {
          from: "aianalyses",
          localField: "_id",
          foreignField: "candidateID",
          as: "aiAnalyze"
        }
      },
      {
        $unwind: {
          path: "$aiAnalyze",
          preserveNullAndEmptyArrays: true
        }
      },
      {
        $project: {
          _id: 1,
          personal: 1,
          status: 1,
          rlRecommendation: 1,
          createdAt: 1,
          updatedAt: { $ifNull: ['$updatedAt', '$createdAt'] },
          matchingScore: '$aiAnalyze.matchingScore',
        }
      },
      {
        $sort: { matchingScore: -1, createdAt: -1 }
      }
    ]);

    const listCandidate: ICanidateWithScore[] =
      candidates.filter((c) => c !== null)
        .map(c => ({
          id: c._id?.toString?.() ?? String(c._id),
          personal: c.personal,
          status: c.status,
          rlRecommendation: c.rlRecommendation ?? null,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
          matchingScore: c.matchingScore ?? null
        }))

    return listCandidate;
  }

  public async updateStatus(candidateID: string, updateData: IStatus): Promise<void> {
    try {
      const updateFields: any = {};

      if (updateData.status) {
        updateFields.status = updateData.status;
      }
      if (updateData.verificationStatus) {
        updateFields.verificationStatus = updateData.verificationStatus;
      }

      if (Object.keys(updateFields).length === 0) {
        throw new Error("Không có trường nào để cập nhật");
      }

      const result = await Candidate.updateOne({
        _id: candidateID
      }, updateFields);

      if (result.modifiedCount === 0) {
        throw new Error("Không thể cập nhật trạng thái ứng viên");
      }
    } catch (error) {
      console.error("Error update status", error);
      throw error;
    }
  }

  public async checkExistsCandidate(email: string): Promise<boolean> {
    const candidate = await Candidate.exists({ "personal.email": email });
    return candidate !== null;
  }

  public async update(candidate: CandidateEntity): Promise<CandidateEntity | null> {
    const { id, ...data } = candidate.getDetailProfile();
    const updatedCandidate = await Candidate.findByIdAndUpdate(
      id,
      { $set: { ...data, updatedAt: new Date() } },
      {
        new: true,
        runValidators: true,
        overwriteImmutable: true,
      });
    return this.mapToEntity(updatedCandidate);
  }

  public async updateRlRecommendation(
    candidateID: string,
    rlRecommendation: IRlRecommendation
  ): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(candidateID)) return;
    await Candidate.updateOne(
      { _id: new mongoose.Types.ObjectId(candidateID) },
      { $set: { rlRecommendation } },
      { timestamps: false }
    );
  }

  public async recordRlFeedback(
    candidateID: string,
    userID: string,
    feedback: IRlHumanFeedback,
    applyStatus: boolean = false
  ): Promise<boolean> {
    if (
      !mongoose.Types.ObjectId.isValid(candidateID) ||
      !mongoose.Types.ObjectId.isValid(userID)
    ) {
      return false;
    }

    const filter = {
      _id: new mongoose.Types.ObjectId(candidateID),
      addedBy: new mongoose.Types.ObjectId(userID),
    };
    const doc = await Candidate.findOne(filter)
      .select('status rlRecommendation')
      .lean<{ status?: string; rlRecommendation?: Record<string, unknown> | null }>();

    if (!doc) return false;

    const updateFields: Record<string, unknown> = doc.rlRecommendation
      ? { 'rlRecommendation.humanFeedback': feedback }
      : {
          rlRecommendation: {
            action: feedback.humanAction,
            actionLabel: feedback.humanActionLabel,
            score: 0,
            qValues: { reject: 0, accept: 0, hold: 0 },
            stateVector: [],
            reasoning: 'Phản hồi trực tiếp từ chuyên viên HR',
            humanFeedback: feedback,
            evaluatedAt: new Date(),
          },
        };

    if (
      applyStatus &&
      feedback.humanAction === 1 &&
      doc.status === 'applied'
    ) {
      updateFields.status = 'screening';
    }

    await Candidate.updateOne(filter, { $set: updateFields });
    return true;
  }

  public async countForStatistics(userId: string, startDate?: Date, endDate?: Date, status?: string): Promise<number> {
    const objectId = new mongoose.Types.ObjectId(userId);
    const filter: any = { addedBy: objectId };
    if (status) filter.status = status;
    if (startDate && endDate) {
      if (status === 'offer') {
        filter.updatedAt = { $gte: startDate, $lt: endDate };
      } else {
        filter.createdAt = { $gte: startDate, $lt: endDate };
      }
    }
    return await Candidate.countDocuments(filter);
  }

  public async getForStatistics(userId: string, startDate?: Date, endDate?: Date, status?: string): Promise<{ createdAt?: Date, updatedAt?: Date }[]> {
    const objectId = new mongoose.Types.ObjectId(userId);
    const filter: any = { addedBy: objectId };
    if (status) filter.status = status;
    if (startDate && endDate) {
      if (status === 'offer') {
        filter.updatedAt = { $gte: startDate, $lt: endDate };
      } else {
        filter.createdAt = { $gte: startDate, $lt: endDate };
      }
    }
    const selectField = status === 'offer' ? 'updatedAt' : 'createdAt';
    const docs = await Candidate.find(filter).select(selectField).lean();
    return docs as { createdAt?: Date, updatedAt?: Date }[];
  }
}
