export const isKept = ({ removedAt }) => !removedAt;

export const byNewest = (a, b) => b.createdAt - a.createdAt;

// The one that is being put together now, or nothing between two newsletters.
export const findCurrent = (issues) => issues.filter((issue) => isKept(issue) && !issue.sentAt).sort(byNewest)[0] || null;

export const nameOfIssue = ({ title }) => title.trim() || 'Newsletter without a name';
