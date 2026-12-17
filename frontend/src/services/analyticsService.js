import api from "./api";

export const getClientTimeZone = () => {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof tz === "string" && tz.trim() ? tz.trim() : "UTC";
  } catch {
    return "UTC";
  }
};

export const getAnalyticsOverviewRequest = async (tz = getClientTimeZone()) => {
  const { data } = await api.get("/analytics/overview", {
    params: tz ? { tz } : undefined,
  });
  return data;
};

export const getSkillsAnalyticsRequest = async () => {
  const { data } = await api.get("/analytics/skills");
  return data;
};
