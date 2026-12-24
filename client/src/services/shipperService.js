import axiosClient from './axiosClient'
import { createImageUploadRequest } from '../utils/imageUpload'

const shipperService = {
  getAssignments: (params = {}) => axiosClient.get('/shipper/assignments', { params }),
  acceptAssignment: (assignmentId) => axiosClient.patch(`/shipper/assignments/${assignmentId}/accept`),
  rejectAssignment: (assignmentId, reason) => axiosClient.patch(`/shipper/assignments/${assignmentId}/reject`, { reason }),
  uploadDeliveryProof: (assignmentId, imageFile) => {
    const { data, config } = createImageUploadRequest({}, imageFile)
    return axiosClient.post(`/shipper/assignments/${assignmentId}/delivery-proof`, data, config)
  },
  completeAssignment: (assignmentId, note = '', codCollected = false) => axiosClient.patch(`/shipper/assignments/${assignmentId}/complete`, { note, codCollected }),
}

export default shipperService
