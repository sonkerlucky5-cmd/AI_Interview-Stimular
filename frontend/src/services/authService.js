import api from "./api";

export const signupRequest = async (payload) => {
  const { data } = await api.post("/auth/signup", payload);
  return data;
};

export const loginRequest = async (payload) => {
  const { data } = await api.post("/auth/login", payload);
  return data;
};

export const logoutRequest = async () => {
  const { data } = await api.post("/auth/logout");
  return data;
};

export const getProfileRequest = async () => {
  const { data } = await api.get("/auth/profile");
  return data;
};

export const updateProfileRequest = async (payload) => {
  const { data } = await api.patch("/auth/profile", payload);
  return data;
};

export const deleteAccountRequest = async (payload) => {
  const { data } = await api.delete("/auth/account", { data: payload });
  return data;
};

export const forgotPasswordRequest = async (payload) => {
  const { data } = await api.post("/auth/forgot-password", payload);
  return data;
};

export const resetPasswordRequest = async (payload) => {
  const { data } = await api.post("/auth/reset-password", payload);
  return data;
};

export const verifyEmailRequest = async (payload) => {
  const { data } = await api.post("/auth/verify-email", payload);
  return data;
};

export const resendVerificationRequest = async () => {
  const { data } = await api.post("/auth/resend-verification");
  return data;
};
