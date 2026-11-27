import { useState, useEffect, useCallback } from "react";
import { toast } from "react-toastify";
import {
  MdExplore,
  MdPlayArrow,
  MdRefresh,
  MdCompareArrows,
  MdCheckCircle,
  MdErrorOutline,
  MdTimeline,
  MdClose,
  MdSchool,
  MdStar,
  MdCode,
  MdOpenInNew,
} from "react-icons/md";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import rlService from "../../../services/client/rlService";
import "./PPOVerification.css";

const ACTION_META = [
  { id: 0, name: "EXTRACT_PINNED", short: "PINNED", desc: "Cào Pinned Repos & Stars (+5.0)" },
  { id: 1, name: "SWITCH_TAB_REPOS", short: "REPOS_TAB", desc: "Chuyển tab Repositories (+2.0)" },
  { id: 2, name: "READ_BIO_README", short: "READ_BIO", desc: "Đọc Bio / Trường học (+3.0)" },
  { id: 3, name: "ABORT_ON_404", short: "ABORT_404", desc: "Dừng sớm khi lỗi 404 (+5.0)" },
  { id: 4, name: "FINISH_AND_SUBMIT", short: "SUBMIT", desc: "Hoàn tất nộp dữ liệu (+10.0)" },
];

const ARCHETYPE_LABELS = {
  all: "Tất cả",
  standard_pinned: "Standard Pinned",
  no_pinned: "No Pinned",
  rich_bio_readme: "Rich Bio/README",
  error_404: "Lỗi 404",
};

const STATE_FLAG_LABELS = [
  "is_profile",
  "is_repos",
  "is_404",
  "has_pinned",
  "has_readme",
  "got_name",
  "got_stars",
  "got_repos",
  "got_school",
  "got_langs",
];

function getActionIdByName(actionName) {
  const found = ACTION_META.find((a) => a.name === actionName);
  return found ? found.id : 0;
}

export default function PPOVerification() {
  const [datasetType, setDatasetType] = useState("synthetic");
  const [episodes, setEpisodes] = useState(200);
  const [clipEpsilon, setClipEpsilon] = useState(0.2);
  const [useActionMasking, setUseActionMasking] = useState(true);
  const [archetypeFilter, setArchetypeFilter] = useState("all");

  const [loading, setLoading] = useState(false);
  const [training, setTraining] = useState(false);

  const [simulationData, setSimulationData] = useState(null);
  const [trainHistory, setTrainHistory] = useState([]);
  const [comparison, setComparison] = useState(null);
  const [selectedProfile, setSelectedProfile] = useState(null);

  const runSimulation = useCallback(
    async (type, masking) => {
      try {
        setLoading(true);
        const res = await rlService.simulatePpo(type, {
          useActionMasking: masking,
          deterministic: true,
        });
        if (res && res.success) {
          setSimulationData(res);
          if (Array.isArray(res.trainingHistory) && res.trainingHistory.length > 0) {
            setTrainHistory((prev) => (prev.length > 0 ? prev : res.trainingHistory));
          }
        } else {
          toast.error(res?.message || "Lỗi khi chạy mô phỏng PPO!");
        }
      } catch (err) {
        toast.error(err?.message || "Không thể kết nối đến backend PPO!");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    runSimulation("synthetic", true);
  }, [runSimulation]);

  const handleToggleDataset = (type) => {
    setDatasetType(type);
    runSimulation(type, useActionMasking);
  };

  const handleTrainPpo = async () => {
    try {
      setTraining(true);
      toast.info(`Đang huấn luyện PPO Actor-Critic (${episodes} episodes)...`);
      const res = await rlService.trainPpoAgent({
        episodes,
        useActionMasking,
        clipEpsilon,
        gamma: 0.99,
        gaeLambda: 0.95,
      });

      if (res && res.success) {
        setTrainHistory(res.history || []);
        toast.success(
          `Huấn luyện PPO hoàn tất (${episodes} episodes) — Avg Reward: +${res.summary?.finalAvgReward ?? 0}!`
        );
        await runSimulation(datasetType, useActionMasking);
      } else {
        toast.error(res?.message || "Huấn luyện PPO thất bại!");
      }
    } catch (err) {
      toast.error(err?.message || "Lỗi khi gọi API huấn luyện PPO!");
    } finally {
      setTraining(false);
    }
  };

  const handleRunComparison = async () => {
    try {
      setLoading(true);
      toast.info("Đang đối chiếu chính sách PPO trên TH1 (Ảo) và TH2 (Thật)...");
      const [resSynth, resReal] = await Promise.all([
        rlService.simulatePpo("synthetic", {
          useActionMasking,
          deterministic: true,
        }),
        rlService.simulatePpo("real", {
          useActionMasking,
          deterministic: true,
        }),
      ]);

      if (resSynth?.success && resReal?.success) {
        setComparison({ synth: resSynth, real: resReal });
        toast.success("Đối chiếu TH1 vs TH2 hoàn tất!");
      } else {
        toast.error("Không thể hoàn tất đối chiếu TH1 vs TH2.");
      }
    } catch (err) {
      toast.error(err?.message || "Lỗi khi so sánh đối chiếu PPO!");
    } finally {
      setLoading(false);
    }
  };

  const summary = simulationData?.summary;
  const profiles = simulationData?.profiles || [];
  const filteredProfiles =
    archetypeFilter === "all"
      ? profiles
      : profiles.filter((p) => p.archetype === archetypeFilter);

  const countByArch = {
    all: profiles.length,
    standard_pinned: profiles.filter((p) => p.archetype === "standard_pinned").length,
    no_pinned: profiles.filter((p) => p.archetype === "no_pinned").length,
    rich_bio_readme: profiles.filter((p) => p.archetype === "rich_bio_readme").length,
    error_404: profiles.filter((p) => p.archetype === "error_404").length,
  };

  return (
    <div className="ppo-container">
      {/* Header */}
      <div className="ppo-header">
        <div className="ppo-header__badge">
          <MdExplore /> HỌC TĂNG CƯỜNG (REINFORCEMENT LEARNING - HK7)
        </div>
        <h1 className="ppo-header__title">
          Môi Trường PPO (Proximal Policy Optimization) — Kiểm Chứng GitHub
        </h1>
        <p className="ppo-header__subtitle">
          MDP 12 chiều kết hợp 5 hành động điều hướng Nanobrowser, mạng Actor-Critic (64 → 32),
          GAE (γ = 0.99, λ = 0.95), Clipped Surrogate Objective (ε = {clipEpsilon}) và Action Masking trên cây DOM.
        </p>
      </div>

      {/* Control Panel */}
      <div className="ppo-card">
        <div className="ppo-card__title">
          <MdExplore /> Bộ Điều Khiển & Tham Số Huấn Luyện PPO
        </div>

        <div className="ppo-controls-grid">
          <div className="ppo-input-group">
            <label>Chọn Tập Dữ Liệu GitHub:</label>
            <div className="ppo-case-toggle">
              <button
                type="button"
                className={`ppo-case-btn ${datasetType === "synthetic" ? "active" : ""}`}
                onClick={() => handleToggleDataset("synthetic")}
              >
                TH1: GitHub ảo (20)
              </button>
              <button
                type="button"
                className={`ppo-case-btn ${datasetType === "real" ? "active" : ""}`}
                onClick={() => handleToggleDataset("real")}
              >
                TH2: GitHub thật (20)
              </button>
            </div>
          </div>

          <div className="ppo-input-group">
            <label htmlFor="ppo-episodes">Số Episode huấn luyện:</label>
            <input
              id="ppo-episodes"
              type="number"
              min="20"
              max="500"
              step="20"
              value={episodes}
              onChange={(e) => setEpisodes(Number(e.target.value) || 200)}
            />
          </div>

          <div className="ppo-input-group">
            <label htmlFor="ppo-clip">Clip Epsilon (ε):</label>
            <input
              id="ppo-clip"
              type="number"
              min="0.05"
              max="0.4"
              step="0.05"
              value={clipEpsilon}
              onChange={(e) => setClipEpsilon(Number(e.target.value) || 0.2)}
            />
          </div>

          <div className="ppo-input-group">
            <label>Kỹ thuật DOM Constraint:</label>
            <label className="ppo-checkbox-label">
              <input
                type="checkbox"
                checked={useActionMasking}
                onChange={(e) => setUseActionMasking(e.target.checked)}
              />
              Action Masking (MDP.md §3.6)
            </label>
          </div>

          <div className="ppo-actions-group">
            <button
              type="button"
              className="ppo-btn ppo-btn--primary"
              disabled={loading || training}
              onClick={() => runSimulation(datasetType, useActionMasking)}
            >
              {loading ? <span className="ppo-spinner" /> : <MdPlayArrow />}
              Chạy Kiểm Chứng
            </button>

            <button
              type="button"
              className="ppo-btn ppo-btn--success"
              disabled={loading || training}
              onClick={handleTrainPpo}
            >
              {training ? <span className="ppo-spinner" /> : <MdRefresh />}
              Huấn Luyện Lại PPO
            </button>

            <button
              type="button"
              className="ppo-btn ppo-btn--secondary"
              disabled={loading || training}
              onClick={handleRunComparison}
            >
              <MdCompareArrows />
              So Sánh TH1 vs TH2
            </button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      {summary && (
        <div className="ppo-kpi-grid">
          <div className="ppo-kpi-card">
            <div className="ppo-kpi-card__label">Tỷ lệ kiểm chứng thành công</div>
            <div className="ppo-kpi-card__value" style={{ color: "#16a34a" }}>
              {summary.successCount} / {summary.totalProfiles} ({summary.successRate}%)
            </div>
            <div className="ppo-kpi-card__sub">
              Hoàn thành trường dữ liệu TB: {summary.avgCompletionRate}%
            </div>
          </div>

          <div className="ppo-kpi-card">
            <div className="ppo-kpi-card__label">Số bước điều hướng TB</div>
            <div className="ppo-kpi-card__value" style={{ color: "#0284c7" }}>
              {summary.avgSteps} / 10
            </div>
            <div className="ppo-kpi-card__sub">
              Tối ưu hóa chi phí bước đi r_step = -0.5
            </div>
          </div>

          <div className="ppo-kpi-card">
            <div className="ppo-kpi-card__label">Độ chính xác nhận diện 404</div>
            <div className="ppo-kpi-card__value" style={{ color: "#ea580c" }}>
              {summary.error404Detected} / {summary.error404Total} ({summary.error404Accuracy}%)
            </div>
            <div className="ppo-kpi-card__sub">
              Dừng sớm tức thì (ABORT_ON_404) sau 1 bước
            </div>
          </div>

          <div className="ppo-kpi-card">
            <div className="ppo-kpi-card__label">Phần thưởng TB / Episode</div>
            <div
              className="ppo-kpi-card__value"
              style={{ color: summary.avgReward >= 0 ? "#16a34a" : "#dc2626" }}
            >
              {summary.avgReward >= 0 ? `+${summary.avgReward}` : summary.avgReward}
            </div>
            <div className="ppo-kpi-card__sub">
              Chế độ: {simulationData?.useActionMasking ? "Action Masking BẬT" : "Không Masking"}
            </div>
          </div>
        </div>
      )}

      {/* MDP Reference Card */}
      <div className="ppo-card" style={{ borderLeft: "4px solid #0087f1" }}>
        <div className="ppo-card__title">
          <MdTimeline style={{ color: "#0087f1" }} /> Không Gian Hành Động (5 Actions) & Siêu Tham Số PPO
        </div>
        <div className="ppo-ref-grid">
          {ACTION_META.map((a) => (
            <span key={a.id} className={`ppo-action-pill ppo-action-pill--${a.id}`}>
              {a.id}: {a.name} — {a.desc}
            </span>
          ))}
        </div>
        <div className="ppo-ref-grid" style={{ marginBottom: 0 }}>
          <span className="ppo-param-pill">State S ∈ ℝ¹²</span>
          <span className="ppo-param-pill">Actor & Critic: 12 → 64 → 32</span>
          <span className="ppo-param-pill">γ = 0.99 | λ_GAE = 0.95</span>
          <span className="ppo-param-pill">c₁ (Value) = 0.5 | c₂ (Entropy) = 0.01</span>
          <span className="ppo-param-pill">PPO Epochs = 4 | Mini-batch = 16</span>
        </div>
      </div>

      {/* 4 Convergence Charts (2x2) */}
      {trainHistory.length > 0 && (
        <div className="ppo-charts-grid">
          <div className="ppo-chart-box">
            <div className="ppo-card__title">
              1. Hội Tụ Phần Thưởng (Episode Reward & Moving Avg)
            </div>
            <ResponsiveContainer width="100%" height={250}>
              <LineChart data={trainHistory}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="episode" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="reward"
                  stroke="#93c5fd"
                  name="Episode Reward"
                  strokeWidth={1.5}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="avgReward"
                  stroke="#0087f1"
                  name="Moving Avg (20 ep)"
                  strokeWidth={2.5}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="ppo-chart-box">
            <div className="ppo-card__title">
              2. Hàm Mất Mát Actor-Critic (Policy Loss & Value Loss)
            </div>
            <ResponsiveContainer width="100%" height={250}>
              <LineChart data={trainHistory}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="episode" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="policyLoss"
                  stroke="#ef4444"
                  name="Policy Loss (L_CLIP)"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="valueLoss"
                  stroke="#f59e0b"
                  name="Value Loss (Critic)"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="ppo-chart-box">
            <div className="ppo-card__title">
              3. Suy Giảm Policy Entropy S[π_θ]
            </div>
            <ResponsiveContainer width="100%" height={250}>
              <LineChart data={trainHistory}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="episode" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="entropy"
                  stroke="#8b5cf6"
                  name="Policy Entropy"
                  strokeWidth={2.5}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="ppo-chart-box">
            <div className="ppo-card__title">
              4. Số Bước Điều Hướng Trung Bình (Steps / Episode)
            </div>
            <ResponsiveContainer width="100%" height={250}>
              <LineChart data={trainHistory}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="episode" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="steps"
                  stroke="#a7f3d0"
                  name="Steps"
                  strokeWidth={1.5}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="avgSteps"
                  stroke="#00a77a"
                  name="Moving Avg Steps"
                  strokeWidth={2.5}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Comparison Section (TH1 vs TH2) */}
      {comparison && (
        <div className="ppo-card">
          <div className="ppo-card__title">
            <MdCompareArrows /> Bảng Đối Chiếu So Sánh Trực Quan: TH1 (GitHub Ảo) vs TH2 (GitHub Thật)
          </div>
          <table className="ppo-compare-table">
            <thead>
              <tr>
                <th>Tiêu chí đánh giá</th>
                <th>TH1: GitHub Ảo (20 hồ sơ)</th>
                <th>TH2: GitHub Thật (20 hồ sơ)</th>
                <th>Nhận xét chính sách PPO</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Tỷ lệ kiểm chứng thành công</td>
                <td>
                  <strong>{comparison.synth.summary.successRate}%</strong> (
                  {comparison.synth.summary.successCount}/{comparison.synth.summary.totalProfiles})
                </td>
                <td>
                  <strong>{comparison.real.summary.successRate}%</strong> (
                  {comparison.real.summary.successCount}/{comparison.real.summary.totalProfiles})
                </td>
                <td>Hội tụ ổn định trên mọi phân loại trang GitHub</td>
              </tr>
              <tr>
                <td>Số bước điều hướng trung bình</td>
                <td>{comparison.synth.summary.avgSteps} bước</td>
                <td>{comparison.real.summary.avgSteps} bước</td>
                <td>Tối ưu lộ trình ngắn nhất, tránh lặp thao tác</td>
              </tr>
              <tr>
                <td>Độ chính xác nhận diện lỗi 404</td>
                <td>
                  <strong>{comparison.synth.summary.error404Accuracy}%</strong>
                </td>
                <td>
                  <strong>{comparison.real.summary.error404Accuracy}%</strong>
                </td>
                <td>Dừng ngay bước 1 khi gặp HTTP 404, tiết kiệm tài nguyên</td>
              </tr>
              <tr>
                <td>Tỷ lệ cào đủ dữ liệu kiểm chứng</td>
                <td>{comparison.synth.summary.avgCompletionRate}%</td>
                <td>{comparison.real.summary.avgCompletionRate}%</td>
                <td>Thu thập đủ Name, Stars, Repos, School, Top Languages</td>
              </tr>
              <tr>
                <td>Phần thưởng trung bình (Avg Reward)</td>
                <td>
                  <strong style={{ color: "#0087f1" }}>+{comparison.synth.summary.avgReward}</strong>
                </td>
                <td>
                  <strong style={{ color: "#00a77a" }}>+{comparison.real.summary.avgReward}</strong>
                </td>
                <td>Chính sách khái quát hóa tốt từ môi trường giả lập sang hồ sơ thật</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* Verification Board */}
      <div className="ppo-card">
        <div className="ppo-card__title">
          <MdTimeline /> Bảng Quỹ Đạo Điều Hướng Kiểm Chứng GitHub (
          {datasetType === "synthetic" ? "TH1: Dữ Liệu Ảo" : "TH2: Dữ Liệu Thật"})
        </div>

        <div className="ppo-filter-bar">
          {Object.entries(ARCHETYPE_LABELS).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`ppo-filter-pill ${archetypeFilter === key ? "active" : ""}`}
              onClick={() => setArchetypeFilter(key)}
            >
              {label} ({countByArch[key] ?? 0})
            </button>
          ))}
        </div>

        <div className="ppo-table-wrapper">
          <table className="ppo-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Ứng viên & GitHub</th>
                <th>Phân loại</th>
                <th>Chuỗi hành động PPO</th>
                <th>Số bước</th>
                <th>Hoàn thành</th>
                <th>Tổng Reward</th>
                <th>Kết quả</th>
                <th>Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {filteredProfiles.map((p, idx) => (
                <tr key={p.id}>
                  <td>
                    <strong>#{idx + 1}</strong>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600, color: "#1f2936" }}>{p.candidateName}</div>
                    <div style={{ fontSize: 12, color: "#64748b" }}>
                      @{p.username} • {p.role}
                    </div>
                  </td>
                  <td>
                    <span className={`ppo-badge ppo-badge--${p.archetype}`}>
                      {ARCHETYPE_LABELS[p.archetype] || p.archetype}
                    </span>
                  </td>
                  <td>
                    <div className="ppo-action-chain">
                      {p.actionSequence.map((actName, sIdx) => {
                        const aid = getActionIdByName(actName);
                        const meta = ACTION_META[aid];
                        return (
                          <span key={`${p.id}-${sIdx}`} className={`ppo-action-pill ppo-action-pill--${aid}`}>
                            {sIdx + 1}.{meta?.short || actName}
                          </span>
                        );
                      })}
                    </div>
                  </td>
                  <td>
                    <strong>{p.steps}</strong> / 10
                  </td>
                  <td>{Math.round(p.completionRatio * 100)}%</td>
                  <td>
                    <strong style={{ color: p.totalReward >= 0 ? "#16a34a" : "#dc2626" }}>
                      {p.totalReward >= 0 ? `+${p.totalReward}` : p.totalReward}
                    </strong>
                  </td>
                  <td>
                    {p.outcome === "VERIFIED_SUCCESS" && (
                      <span className="ppo-badge ppo-badge--success">
                        <MdCheckCircle /> Xác thực xong
                      </span>
                    )}
                    {p.outcome === "ABORTED_404_CORRECTLY" && (
                      <span className="ppo-badge ppo-badge--abort">
                        <MdErrorOutline /> Dừng 404 chuẩn
                      </span>
                    )}
                    {p.outcome === "FAILED_OR_INCOMPLETE" && (
                      <span className="ppo-badge ppo-badge--failed">
                        <MdErrorOutline /> Chưa hoàn tất
                      </span>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="ppo-btn ppo-btn--secondary"
                      style={{ padding: "5px 10px", fontSize: 12 }}
                      onClick={() => setSelectedProfile(p)}
                    >
                      <MdTimeline /> Xem Trace
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Trajectory Inspector Modal */}
      {selectedProfile && (
        <div
          className="ppo-modal-backdrop"
          onClick={() => setSelectedProfile(null)}
        >
          <div
            className="ppo-modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                marginBottom: 14,
              }}
            >
              <div>
                <h2 style={{ fontSize: 19, fontWeight: 700, color: "#1f2936", marginBottom: 4 }}>
                  Quỹ Đạo PPO: {selectedProfile.candidateName} (@{selectedProfile.username})
                </h2>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                  <span className={`ppo-badge ppo-badge--${selectedProfile.archetype}`}>
                    {ARCHETYPE_LABELS[selectedProfile.archetype]}
                  </span>
                  <span style={{ fontSize: 12.5, color: "#475569" }}>{selectedProfile.role}</span>
                  <a
                    href={selectedProfile.githubUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      fontSize: 12.5,
                      color: "#0087f1",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 3,
                    }}
                  >
                    {selectedProfile.githubUrl} <MdOpenInNew />
                  </a>
                </div>
              </div>
              <button
                type="button"
                aria-label="Đóng modal"
                onClick={() => setSelectedProfile(null)}
                style={{
                  border: "none",
                  background: "#f1f5f9",
                  borderRadius: 8,
                  padding: 6,
                  cursor: "pointer",
                  display: "flex",
                }}
              >
                <MdClose size={20} />
              </button>
            </div>

            {/* Profile Summary */}
            <div
              style={{
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
                borderRadius: 10,
                padding: 12,
                marginBottom: 16,
                fontSize: 13,
                color: "#334155",
                lineHeight: 1.6,
              }}
            >
              {selectedProfile.is404 ? (
                <div style={{ color: "#dc2626", fontWeight: 600 }}>
                  Trang trả về HTTP 404 Not Found — Không có thông tin hồ sơ.
                </div>
              ) : (
                <>
                  <div>
                    <MdSchool style={{ verticalAlign: -2, marginRight: 4 }} />
                    <strong>Trường học:</strong> {selectedProfile.school || "N/A"}
                  </div>
                  <div>
                    <MdStar style={{ verticalAlign: -2, marginRight: 4, color: "#eab308" }} />
                    <strong>Tổng Stars:</strong> {selectedProfile.totalStars} |{" "}
                    <MdCode style={{ verticalAlign: -2, marginRight: 4 }} />
                    <strong>Ngôn ngữ:</strong>{" "}
                    {selectedProfile.topLanguages?.join(", ") || "N/A"}
                  </div>
                  {selectedProfile.bio && (
                    <div>
                      <strong>Bio:</strong> {selectedProfile.bio}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Step-by-step Trace */}
            <h3 style={{ fontSize: 15, fontWeight: 700, color: "#1f2936", marginBottom: 10 }}>
              Chi tiết từng bước ra quyết định ({selectedProfile.trace.length} bước, Tổng thưởng:{" "}
              {selectedProfile.totalReward >= 0
                ? `+${selectedProfile.totalReward}`
                : selectedProfile.totalReward}
              )
            </h3>

            {selectedProfile.trace.map((step) => (
              <div key={step.step} className="ppo-trace-step">
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    marginBottom: 10,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <strong>Bước {step.step}</strong>
                    <span className="ppo-param-pill">
                      Trang: {step.pageBefore} → {step.pageAfter}
                    </span>
                    <span className={`ppo-action-pill ppo-action-pill--${step.action}`}>
                      {step.actionName}
                    </span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12.5 }}>
                    <span>
                      V(s): <strong>{step.valueEstimate}</strong>
                    </span>
                    <span>
                      Entropy: <strong>{step.entropy}</strong>
                    </span>
                    <strong style={{ color: step.reward >= 0 ? "#16a34a" : "#dc2626" }}>
                      r = {step.reward >= 0 ? `+${step.reward}` : step.reward}
                    </strong>
                  </div>
                </div>

                <div style={{ fontSize: 12.5, color: "#475569", marginBottom: 10 }}>
                  <strong>Kết quả bước:</strong> {step.actionStatus}
                  {step.message && step.message !== step.actionStatus ? ` — ${step.message}` : ""}
                </div>

                {/* Actor Probability Distribution */}
                <div style={{ marginBottom: 8 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "#334155", marginBottom: 6 }}>
                    Phân phối xác suất Actor π_θ(a | s):
                  </div>
                  {ACTION_META.map((act) => {
                    const prob = step.probs[act.id] ?? 0;
                    const pct = (prob * 100).toFixed(1);
                    const isAllowed = step.actionMask[act.id] !== false;
                    const isChosen = step.action === act.id;
                    return (
                      <div key={act.id} className="ppo-prob-row">
                        <span
                          style={{
                            fontFamily: "monospace",
                            fontWeight: isChosen ? 700 : 500,
                            color: isChosen ? "#0072f7" : isAllowed ? "#334155" : "#94a3b8",
                          }}
                        >
                          {act.name}
                          {!isAllowed ? " (Mask)" : ""}
                        </span>
                        <div className="ppo-prob-track">
                          <div
                            className={`ppo-prob-fill ${isChosen ? "ppo-prob-fill--chosen" : ""}`}
                            style={{ width: `${Math.min(100, prob * 100)}%` }}
                          />
                        </div>
                        <span
                          style={{
                            textAlign: "right",
                            fontFamily: "monospace",
                            fontWeight: isChosen ? 700 : 400,
                            color: isChosen ? "#0072f7" : "#475569",
                          }}
                        >
                          {pct}%
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* 12-dim State Snapshot */}
                <div>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: "#475569" }}>
                    Vector trạng thái 12 chiều (s_t trước hành động):
                  </div>
                  <div className="ppo-state-tags">
                    {STATE_FLAG_LABELS.map((lbl, i) => {
                      const active = (step.stateBefore[i] ?? 0) >= 0.5;
                      return (
                        <span
                          key={lbl}
                          className={`ppo-state-tag ${active ? "ppo-state-tag--on" : ""}`}
                        >
                          {lbl}={step.stateBefore[i] ?? 0}
                        </span>
                      );
                    })}
                    <span className="ppo-state-tag">
                      step_ratio={(step.stateBefore[10] ?? 0).toFixed(1)}
                    </span>
                    <span className="ppo-state-tag ppo-state-tag--on">
                      completion={(step.stateBefore[11] ?? 0).toFixed(1)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
