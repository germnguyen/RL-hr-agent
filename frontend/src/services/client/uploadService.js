import API from "./index";

const uploadService = {
  uploadCV: async (file, jobID, avatarFile = null) => {
    const formData = new FormData();
    formData.append("cv", file);
    if (avatarFile) formData.append("avatar", avatarFile);
    if (jobID) formData.append("jobID", jobID);

    const res = await API.post("/upload/cv", formData, {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    });
    return res;
  },
};

export default uploadService;
