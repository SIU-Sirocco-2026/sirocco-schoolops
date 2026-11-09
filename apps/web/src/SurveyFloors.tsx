// SPDX-License-Identifier: Apache-2.0
import { IconClipboardText, IconExternalLink } from "@tabler/icons-react";
import { surveyFloorLabel, surveySource, type CampusSurvey } from "./campus-survey.js";

export function SurveyFloors({ survey }: { survey: CampusSurvey }) {
  return <section className="survey-floors" aria-label={`Khảo sát tầng của ${survey.name}`}>
    <h3><IconClipboardText size={19} aria-hidden="true" />Tầng và công năng theo khảo sát</h3>
    <p className="survey-source-note">{surveySource.dateLabel}. Số phòng chỉ hiển thị tại các dòng có ghi rõ số lượng.</p>
    {survey.note && <p>{survey.note}</p>}
    {survey.floors.length > 0 && <ol className="survey-floor-list">
      {survey.floors.map(floor => <li key={floor.level}>
        <div className="survey-floor-heading"><strong>{surveyFloorLabel(floor.level)}</strong>
          <span>{floor.rooms === null ? "Chưa ghi số phòng" : `${floor.rooms} phòng ghi nhận`}</span>
        </div>
        <p>{floor.use}</p>
      </li>)}
    </ol>}
    <details className="survey-original">
      <summary>Ghi chú gốc trong bảng khảo sát</summary>
      {survey.floors.map(floor => <p key={floor.cell}><span className="survey-cell">{floor.cell}</span> {floor.original}</p>)}
      {survey.noteCell && <p><span className="survey-cell">{survey.noteCell}</span> 2 tầng</p>}
    </details>
    <a className="survey-source-link" href={surveySource.url} target="_blank" rel="noreferrer">Mở bảng khảo sát<IconExternalLink size={15} aria-hidden="true" /></a>
  </section>;
}
