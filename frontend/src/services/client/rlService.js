import API from "./index";

const rlService = {
  getDatasets: async () => {
    return await API.get("/rl/datasets");
  },

  trainAgent: async (episodes = 100) => {
    return await API.post("/rl/train", { episodes });
  },

  simulate: async (datasetType = "synthetic", budgetK = 5) => {
    return await API.post("/rl/simulate", { datasetType, budgetK });
  },

  sendFeedback: async (payload) => {
    return await API.post("/rl/feedback", payload);
  },

  evaluateCandidates: async (payload = { force: true }) => {
    return await API.post("/rl/evaluate-candidates", payload);
  },

  getPpoDatasets: async () => {
    return await API.get("/rl/ppo/datasets");
  },

  trainPpoAgent: async (
    params = { episodes: 200, useActionMasking: true, clipEpsilon: 0.2 }
  ) => {
    return await API.post("/rl/ppo/train", params);
  },

  simulatePpo: async (datasetType = "synthetic", options = {}) => {
    return await API.post("/rl/ppo/simulate", { datasetType, ...options });
  },
};

export default rlService;
