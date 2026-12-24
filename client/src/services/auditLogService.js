import axiosClient from './axiosClient'

const auditLogService = {
  async getAdminAuditLogs(params = {}) {
    const cleanParams = Object.fromEntries(
      Object.entries(params).filter(([, value]) => value !== '' && value !== null && value !== undefined)
    )
    return axiosClient.get('/admin/audit-logs', { params: cleanParams })
  },
}

export default auditLogService
