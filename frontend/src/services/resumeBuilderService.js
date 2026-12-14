import api from "./api";

export const listBuilderResumesRequest = async () => {
  const { data } = await api.get("/resume-builder");
  return data;
};

export const getBuilderResumeRequest = async (id) => {
  const { data } = await api.get(`/resume-builder/${id}`);
  return data;
};

export const createBuilderResumeRequest = async (payload) => {
  const { data } = await api.post("/resume-builder", payload);
  return data;
};

export const updateBuilderResumeRequest = async (id, payload) => {
  const { data } = await api.patch(`/resume-builder/${id}`, payload);
  return data;
};

export const deleteBuilderResumeRequest = async (id) => {
  const { data } = await api.delete(`/resume-builder/${id}`);
  return data;
};

export const improveResumeTextRequest = async (id, payload) => {
  const { data } = await api.post(`/resume-builder/${id}/improve`, payload);
  return data;
};

export const saveBuilderAsResumeRequest = async (id) => {
  const { data } = await api.post(`/resume-builder/${id}/save-as-resume`);
  return data;
};

export const importResumeFromUploadedRequest = async (resumeId) => {
  const { data } = await api.post(`/resume-builder/import-from-resume/${resumeId}`);
  return data;
};

export const keywordCheckResumeRequest = async (id, payload) => {
  const { data } = await api.post(`/resume-builder/${id}/keyword-check`, payload);
  return data;
};
