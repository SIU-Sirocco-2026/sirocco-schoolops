import { sourceRooms, sourceVenues } from "./siu-rooms.generated.js";
// SPDX-License-Identifier: Apache-2.0
// Transcribed from the user's sheet; blank/unspecified counts remain unknown.
export const surveySource = {
  url: "/data/room.txt",
  label: "Danh sách phòng do người dùng cung cấp (room.txt)",
  capturedOn: "2026-11-18",
  dateLabel: "Theo danh sách room.txt; số lượng chỉ tính phòng có mã",
};
export type SurveyFloor = { level: string; rooms: number | null; use: string; cell: string; original: string };
export type CampusSurvey = { id: string; name: string; address: string; addressBasis: "map"; floors: SurveyFloor[]; note?: string; noteCell?: string };
const floor = (level: string, rooms: number | null, use: string, cell: string, original: string): SurveyFloor => ({ level, rooms, use, cell, original });
export const historicalCampusSurveys: CampusSurvey[] = [
  { id: "SIU-LEW", name: "Lewis Campus", address: "8C Tống Hữu Định", addressBasis: "map", floors: [
    floor("Trệt", 1, "Chưa ghi công năng", "D2", "Trệt: 1 ph"),
    floor("1", 1, "Phòng máy", "D3", "Tầng 1: 1ph máy"),
    floor("2", 3, "Có y tế và phòng đào tạo; chưa tách đủ công năng từng phòng", "D4", "Tầng 2: 3 ph ( y tế + phòng đào tạo)"),
    floor("3", 4, "1 hội trường, 1 phòng học, 2 phòng giáo viên", "D5", "Tầng 3: 4 ph ( 1 hội trg, 1ph học + 2 ph gv)"),
    floor("4", 5, "Chưa ghi công năng từng phòng", "D6", "Tầng 4: 5ph "),
    floor("5", 5, "Chưa ghi công năng từng phòng", "D7", "Tầng 5: 5 phòng"),
    floor("Thượng", 1, "Phòng nấu ăn", "D8", "Tầng thuợng : 1 ph nấu ăn"),
  ] },
  { id: "SIU-ELI", name: "Eliot Campus", address: "7, 9 Tống Hữu Định", addressBasis: "map", floors: [
    floor("Trệt", 1, "Chưa ghi công năng", "B11", "Tầng trệt : 1 ph"),
    floor("M", 1, "Chưa ghi công năng", "B12", "Tầng M : 1ph"),
    floor("1", 2, "2 phòng máy", "B13", "Tầng 1: 2 ph máy"),
    floor("2", 3, "1 phòng máy, 1 phòng chưa ghi công năng, 1 phòng dụng cụ", "B14", "Tầng 2: 1 ph máy + 1 ph + 1ph dụng cụ"),
  ] },
  { id: "SIU-MCC", name: "McCarthy Campus", address: "10 Tống Hữu Định", addressBasis: "map", floors: [
    floor("Trệt", 2, "1 phòng máy, 1 phòng thuyết trình", "C2", "Trệt: 2ph ( 1ph máy + 1 ph thuyết trình) "),
    floor("1", 3, "Chưa ghi công năng từng phòng", "C3", "Tầng 1: 3ph"),
    floor("2", 3, "Chưa ghi công năng từng phòng", "C4", "Tầng 2: 3ph"),
    floor("3", 3, "Chưa ghi công năng từng phòng", "C5", "Tầng 3: 3ph"),
    floor("4", 2, "1 lab, 1 phòng chưa ghi công năng", "C6", "Tầng 4: 2ph ( lab + 1ph)"),
  ] },
  { id: "SIU-FLE", name: "Fleming Campus", address: "16 Tống Hữu Định", addressBasis: "map", floors: [
    floor("Trệt", 1, "Phòng quản lý", "B2", "Tầng trệt: 1 phòng quản lý"),
    floor("1", 1, "Thư viện", "B3", "Tầng 1: 1 phòng thư viện"),
    floor("2", 3, "Chưa ghi công năng từng phòng", "B4", "Tầng 2: 3 phòng"),
    floor("3", 3, "2 phòng và 1 phòng khách sạn", "B5", "Tầng 3: 2 phòng + 1 phòng khách sạn"),
    floor("4", 3, "Chưa ghi công năng từng phòng", "B6", "Tầng 4: 3 phòng"),
    floor("5", 2, "1 phòng media, 1 hội trường", "B7", "Tầng 5: 1 ph media + 1 ph hội trường"),
    floor("Thượng", null, "Bảng chỉ ghi tầng thượng, chưa ghi phòng", "B8", "Tầng thuợng"),
  ] },
  { id: "SIU-DOA", name: "Đông A Campus", address: "18 Tống Hữu Định", addressBasis: "map", floors: [
    floor("Trệt", null, "Bảng chỉ ghi tầng trệt", "A2", "Trệt"),
    floor("M", null, "Phòng âm thanh; chưa ghi số lượng", "A3", "Tầng M : Phòng âm thanh"),
    floor("1", null, "Thư viện; chưa ghi số lượng", "A4", "Tầng 1 : Thư viện"),
    floor("2", null, "Khu nghỉ trưa; chưa ghi số lượng phòng", "A5", "Tầng 2 : Khu nghỉ trưa"),
    floor("3", 6, "Chưa ghi công năng từng phòng", "A6", "Tầng 3: 6 phòng"),
    floor("4", 4, "4 phòng và sàn khởi nghiệp; sàn không tính thêm là một phòng", "A7", "Tầng 4: 4 phòng + sàn khởi nghiệp"),
    floor("Thượng", 2, "1 phòng máy, 1 phòng khoa/tư vấn", "A8", "Tầng thuợng: 2 phòng ( 1 phòng máy + 1 phòng khoa/ tư vấn)"),
  ] },
  { id: "SIU-GRAD", name: "SIU Graduate School", address: "11 Tống Hữu Định", addressBasis: "map", floors: [],
    note: "Bảng ghi 2 tầng, chưa có danh sách tầng hoặc số phòng.", noteCell: "C11" },
];
export const campusSurveys: CampusSurvey[] = historicalCampusSurveys.map(campus => {
  const rooms = sourceRooms.filter(r => "SIU-" + r.roomId.slice(0, 3) === campus.id);
  if (!rooms.length) return { ...campus, floors: [], note: "room.txt chưa cung cấp danh sách tầng và phòng của tòa này." };
  const venues = sourceVenues.filter(v => v.building === rooms[0]!.building);
  const levels = [...new Set([...rooms, ...venues].sort((a,b) => a.sourceLine-b.sourceLine).map(r => r.floor))];
  return { ...campus, floors: levels.map(level => {
    const entries = rooms.filter(r => r.floor === level);
    const descriptions = [...entries.map(r => r.roomName === r.roomId ? r.roomId : r.roomId + " · " + r.roomName), ...venues.filter(v => v.floor === level).map(v => v.name)];
    return { level, rooms: entries.length || null, use: descriptions.join("; "), original: descriptions.join("; "), cell: "room.txt · " + level };
  }) };
});
export const surveyFor = (id: string) => campusSurveys.find(campus => campus.id === id);
export const surveyFloorLabel = (level: string) => level === "Trệt" ? "Tầng trệt" : level === "Thượng" ? "Tầng thượng" : `Tầng ${level}`;
