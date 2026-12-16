import { MANUAL_WORKFLOW_STATUSES as steps } from '../../../idc-operations-hub/src/lib/workflowStatus'
const status = (row) => steps[row.step - 1].label
const stageColor = (n) =>
  n === 16 || n === 17
    ? 'coral'
    : n === 5 || n === 3
    ? 'gold'
    : n >= 13 || n === 9
    ? 'green'
    : n === 12 || n === 11
    ? 'blue'
    : 'slate'
function Status({ row }) {
  return (
    <span className={'status ' + stageColor(row.step)}>
      <i />
      {status(row)}
    </span>
  )
}
export { steps, status, Status }
