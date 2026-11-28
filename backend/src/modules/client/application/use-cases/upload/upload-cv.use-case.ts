import type { ICandidateWriteRepo, ICandidateReadRepo } from '../../../application/ports/repositories/candidate.interface';
import type { IJobReadRepo } from '../../../application/ports/repositories/job.interface';
import type { IUploadService } from '../../../application/ports/services/upload.service';
import type { IAIService } from '../../../application/ports/services/ai.service';
import { CandidateEntity } from '../../../domain/candidate/candidate.entity';
import type {
  ICandidateDetailProfile,
  ICandidateProps,
  IRlRecommendation,
} from '../../../domain/candidate';
import { DqnScreeningService } from '../../../infrastructure/rl/services/dqnScreening.service';

export interface IOutputDTO {
  candidate: ICandidateDetailProfile;
  rlRecommendation?: IRlRecommendation | null;
}

export class UploadCVUseCase {
  constructor(
    private readonly candidateRepo: ICandidateWriteRepo & ICandidateReadRepo,
    private readonly jobRepo: IJobReadRepo,
    private readonly uploadSvc: IUploadService,
    private readonly geminiSvc: IAIService,
    private readonly dqnScreeningSvc: DqnScreeningService = new DqnScreeningService(),
  ) { }

  async execute(
    userID: string,
    jobID: string,
    cvFile: Express.Multer.File,
    avatarFile?: Express.Multer.File,
  ): Promise<IOutputDTO> {
    if (!cvFile) throw new Error('No file uploaded');

    const job = await this.jobRepo.getById(jobID);
    if (!job) throw new Error('Công việc không đúng');

    const filesToUpload = [cvFile];
    if (avatarFile) {
      filesToUpload.push(avatarFile);
    }

    const shouldExtractWithAI =
      cvFile.mimetype === 'application/pdf' || cvFile.mimetype.startsWith('image/');

    if (shouldExtractWithAI) {
      console.log('Đang upload Cloudinary song song với Gemini OCR...');
    }

    const [fileUrls, aiExtracted] = await Promise.all([
      this.uploadSvc.uploadCloud(filesToUpload),
      shouldExtractWithAI
        ? this.geminiSvc.extractCV(cvFile.buffer, cvFile.mimetype)
        : Promise.resolve({}),
    ]);

    if (!fileUrls || fileUrls.length === 0) throw new Error('Upload CV thất bại');

    const cvLink = fileUrls[0];
    const avatarLink = avatarFile && fileUrls[1] ? fileUrls[1] : undefined;

    const extractedData: any = aiExtracted;

    if (!extractedData) {
      throw new Error('Không thể trích xuất dữ liệu từ CV bằng AI. Vui lòng kiểm tra cấu hình GEMINI_API_KEY hoặc thử lại sau.');
    }

    const personalData = extractedData.personal as Record<string, any> | undefined;
    const email = personalData?.email;

    if (!email) {
      throw new Error('không thể trích xuất được Email từ CV ');
    }

    let newCandidate: CandidateEntity | null = null;
    let candidate = await this.candidateRepo.findByEmail(email);

    if (candidate) {
      candidate.update(extractedData, cvLink, avatarLink);
      candidate.setJobID(jobID);
      candidate.setAddedBy(userID);
      candidate.refreshCreatedAt();
      newCandidate = await this.candidateRepo.update(candidate);
    } else {
      const candidateProps: ICandidateProps = {
        ...extractedData,
        addedBy: userID,
        jobID: jobID,
        personal: {
          ...extractedData.personal,
          cvLink: cvLink,
          avatar: avatarLink
        }
      };
      const candidate = CandidateEntity.create(candidateProps);
      newCandidate = await this.candidateRepo.create(candidate);
    }

    if (!newCandidate) throw new Error('Lưu hồ sơ ứng viên thất bại!');

    let rlRecommendation: IRlRecommendation | null = null;
    try {
      rlRecommendation = await this.dqnScreeningSvc.evaluateCandidateForJob(newCandidate, job);
      newCandidate.setRlRecommendation(rlRecommendation);
      const updatedWithRl = await this.candidateRepo.update(newCandidate);
      if (updatedWithRl) {
        newCandidate = updatedWithRl;
      }
    } catch (rlError) {
      console.error('Lỗi khi chạy DQN Agent gợi ý tuyển dụng:', rlError);
    }

    return {
      candidate: newCandidate.getDetailProfile(),
      rlRecommendation,
    };
  }
}
