import { requestJavaApi } from './http.js'

export async function getAllStudents(token) {
  const first = await requestJavaApi(token, '/user/students?page=0&size=100&sort=ISU,asc')
  const students = [...(first.data ?? [])]

  for (let page = 1; page < (first.totalPages ?? 1); page += 1) {
    const result = await requestJavaApi(token, `/user/students?page=${page}&size=100&sort=ISU,asc`)
    students.push(...(result.data ?? []))
  }
  return students
}

