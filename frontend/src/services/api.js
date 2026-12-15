import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:5000/api",
  withCredentials: true,
  timeout: 30000,
  headers: {
    "Content-Type": "application/json",
  },
});

export const getApiErrorMessage = (error, fallbackMessage = "Something went wrong.") =>
  error?.response?.data?.message || fallbackMessage;

export default api;
