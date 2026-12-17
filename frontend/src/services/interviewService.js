import api from "./api";

const inFlightStartRequests = new Map();

export const createStartInterviewRequester = (postFn = api.post) => async (id) => {
  const key = String(id || "");
  if (key && inFlightStartRequests.has(key)) {
    return inFlightStartRequests.get(key);
  }
  const requestPromise = (async () => {
    const { data } = await postFn(`/interviews/${id}/start`);
    return data;
  })().finally(() => {
    if (key) {
      inFlightStartRequests.delete(key);
    }
  });

  if (key) {
    inFlightStartRequests.set(key, requestPromise);
  }
  return requestPromise;
};

export const createInterviewRequest = async (payload) => {
  const { data } = await api.post("/interviews", payload);
  return data;
};

export const getInterviewsRequest = async (params = {}) => {
  const { data } = await api.get("/interviews", { params });
  return data;
};

export const getInterviewByIdRequest = async (id) => {
  const { data } = await api.get(`/interviews/${id}`);
  return data;
};

export const startInterviewRequest = createStartInterviewRequester((url) => api.post(url));

export const submitAnswerRequest = async (id, payload) => {
  const { data } = await api.post(`/interviews/${id}/answers`, payload);
  return data;
};

export const nextQuestionRequest = async (id) => {
  const { data } = await api.post(`/interviews/${id}/next-question`);
  return data;
};

export const completeInterviewRequest = async (id) => {
  const { data } = await api.post(`/interviews/${id}/complete`);
  return data;
};

export const abandonInterviewRequest = async (id) => {
  const { data } = await api.post(`/interviews/${id}/abandon`);
  return data;
};

export const getInterviewStatusRequest = async () => {
  const { data } = await api.get("/interviews/status");
  return data;
};

export const getInterviewEvaluationsRequest = async (id) => {
  const { data } = await api.get(`/interviews/${id}/evaluations`);
  return data;
};

export const retryEvaluationsRequest = async (id, payload = {}) => {
  const { data } = await api.post(`/interviews/${id}/retry-evaluations`, payload);
  return data;
};
