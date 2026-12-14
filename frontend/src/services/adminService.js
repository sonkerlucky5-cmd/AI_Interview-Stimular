import api from "./api";

export const getAdminOverviewRequest = async () => {
  const { data } = await api.get("/admin/overview");
  return data.data;
};

export const getAdminUsersRequest = async (params = {}) => {
  const { data } = await api.get("/admin/users", { params });
  return data.data;
};

export const updateAdminUserRoleRequest = async (userId, role) => {
  const { data } = await api.patch(`/admin/users/${userId}`, { role });
  return data;
};
