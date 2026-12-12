// Label for the course reference an AI-suggested TOS item was based on (shown beside the item,
// never inside the student-facing question text).
export const formatReferenceSource = (src) => {
    if (!src || !src.title) return '';
    return src.chapter ? `${src.title}, ${src.chapter}` : src.title;
};
