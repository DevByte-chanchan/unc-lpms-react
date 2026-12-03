// controllers/courseDetailsController.js
const { Course, ProgramCourseOffering, Prerequisite, AcademicPeriod } = require('../../models');
const { findOfferingByPcIdAndRev, markOfferingModified } = require('../../utils/versionHelper');
const { catalogResolver, programCodesById, isPlaceholderDescription } = require('../../services/courseCatalog');
const { FIXED_MESSAGE, fixedFieldChanges, describeEdit } = require('../../utils/courseFixedFields');
const { fromCourse } = require('../../utils/m1/courseNumbers');
const { deriveLearningPlanDeadline, isLearningPlanOverdue } = require('../../utils/deadlineHelper');

async function getCourseDetailsByPcOffering(req, res) {
    try {
        // Extract parameters from the route structure
        const { pcId, revNum } = req.params;

        if (!pcId || !revNum) {
            return res.status(400).json({ message: 'pcId and revNum are required' });
        }

        // 1. Fetch the specific version of the Program Course Offering
        const pco = await findOfferingByPcIdAndRev(pcId, revNum, {
            include: [
                {
                    model: Course,
                    as: 'Course',
                    attributes: [
                        'course_id', 'course_no', 'course_title', 'credit',
                        'contact_hrs', 'classification', 'cmo', 'year_lvl', 'term'
                    ]
                },
                {
                    model: AcademicPeriod,
                    as: 'period',
                    required: false
                }
            ]
        });

        if (!pco) return res.status(404).json({ message: 'Program Course Offering version not found' });

        let resolvedPeriod = pco.period || null;
        if (!resolvedPeriod && pco.school_year && pco.semester) {
            const periods = await AcademicPeriod.findAll({ raw: true });
            const normSy = (s) => String(s || '').replace(/^sy\s*/i, '').replace(/\s+/g, '');
            const normSem = (s) => {
                const v = String(s || '').trim().toLowerCase();
                if (v.includes('sum') || v === '3') return '3';
                if (v.startsWith('2') || v.includes('second')) return '2';
                if (v.startsWith('1') || v.includes('first')) return '1';
                return v;
            };
            resolvedPeriod = periods.find(
                (p) => normSy(p.school_year) === normSy(pco.school_year) && normSem(p.semester) === normSem(pco.semester)
            ) || null;
        }
        const lpDeadline = deriveLearningPlanDeadline(resolvedPeriod);
        const isApproved = Boolean(pco.approved_at);
        const isOverdue = isLearningPlanOverdue(lpDeadline, isApproved);

        // The course as THIS term has it (its year level's curriculum revision: units, hours,
        // CMO, year level), else the shared course row.
        let snapshot = null;
        try { snapshot = typeof pco.course_snapshot === 'string' ? JSON.parse(pco.course_snapshot) : pco.course_snapshot; } catch { snapshot = null; }
        const plain = pco.Course ? pco.Course.get({ plain: true }) : null;
        const fromTerm = Object.fromEntries(Object.entries(snapshot || {})
            .filter(([k, v]) => v !== undefined && v !== null && plain && k in plain));
        const course = plain ? { ...plain, ...fromTerm } : null;

        // 2. Fetch the prerequisite course details using the retrieved course_id
        let prerequisites = '';
        if (course && course.course_id) {
            const prereqRecords = await Prerequisite.findAll({
                where: { course_id: course.course_id },
                include: [{
                    model: Course,
                    as: 'PrereqCourse',
                    attributes: ['course_no', 'course_title']
                }]
            });

            const prereqTitles = prereqRecords
                .map(r => r.PrereqCourse ? r.PrereqCourse.course_title : null)
                .filter(Boolean);

            prerequisites = prereqTitles.length ? prereqTitles.join(', ') : '';
        }

        // 3. The built-in catalog (course_catalog_info: the registrar's Program of Study, as
        //    uploaded on Course Offerings / Program Documents) for this program and course.
        //    - Classification: ALWAYS the catalog's (read-only in the plan); the course row's
        //      own value only when the catalog has none. Every view of a plan reads it here:
        //      Course Details (Composition), the approver view, the preview and the PDF export.
        //    - Description: the catalog's while the plan has none; what the instructor typed wins.
        let catalog = null;
        const noDescription = isPlaceholderDescription(pco.course_description);
        if (course) {
            const codes = await programCodesById([pco.program_id]);
            catalog = (await catalogResolver())(codes.get(Number(pco.program_id)) || null, course.course_no);
        }

        const formatOfferingTerm = (offering, fallback) => {
            if (offering?.semester && offering?.school_year) {
                const raw = String(offering.semester).trim();
                const semLabel = /^1(st)?(\s+sem(ester)?)?$/i.test(raw)
                    ? '1st Semester'
                    : /^2(nd)?(\s+sem(ester)?)?$/i.test(raw)
                        ? '2nd Semester'
                        : /^(3|summer|mid-?year)$/i.test(raw)
                            ? 'Summer'
                            : raw;
                return `${semLabel} SY ${offering.school_year}`;
            }
            return fallback || '';
        };

        // 4. Construct the response payload
        const response = {
            code: course ? course.course_no : '',
            name: course ? course.course_title : '',
            description: (noDescription && catalog && catalog.description) || pco.course_description || '',
            credits: course ? course.credit : '',
            contact: course ? course.contact_hrs : '',
            prerequisites,
            class: (catalog && catalog.classification) || (course && course.classification) || '',
            cmo: course ? course.cmo : '',
            revision: pco.revision_number,
            year: course ? course.year_lvl : '',
            sem: formatOfferingTerm(pco, course ? course.term : ''),
            // The hours rule (utils/m1/courseNumbers.js): 1 unit = 18 h; exams 10 h with a lab, 6 without.
            ...(() => {
                const n = course ? fromCourse(course) : null;
                return n ? { hrs_per_week: n.hrs_per_week, total_hours: n.total_hours, exam_hours: n.exam_hours, topic_hours: n.topic_hours } : {};
            })(),
            deadline: lpDeadline.deadline,
            deadlineDate: lpDeadline.deadlineDate,
            advanceReminderDate: lpDeadline.advanceReminderDate,
            classesStartDate: lpDeadline.classesStartDate,
            overdueDate: lpDeadline.overdueDate,
            overdueAt: lpDeadline.overdueAt,
            approvedAt: pco.approved_at || null,
            isOverdue
        };

        return res.json(response);
    } catch (err) {
        console.error('getCourseDetailsByPcOffering error:', err);
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function updateCourseDetailsByPcOffering(req, res) {
    try {
        const { pcId, revNum } = req.params;
        const { code, name, description, credits, contact, prerequisites, class: classification, cmo, year, sem } = req.body;

        if (!pcId || !revNum) return res.status(400).json({ message: 'pcId and revNum are required' });

        const pco = await findOfferingByPcIdAndRev(pcId, revNum, {
            include: [{ model: Course, as: 'Course' }]
        });

        if (!pco) return res.status(404).json({ message: 'Program Course Offering version not found' });

        // Only the description is editable: the rest comes from the Program of Study revision.
        const fixedChanged = fixedFieldChanges(pco.Course, req.body || {}, {
            code: 'course_no', name: 'course_title', credits: 'credit', contact: 'contact_hrs',
            class: 'classification', cmo: 'cmo', year: 'year_lvl', sem: 'term',
        });
        if (fixedChanged.length) return res.status(403).json({ message: FIXED_MESSAGE, fields: fixedChanged });

        let hasAnyChanges = false;
        // Update ProgramCourseOffering (course_description), with who/when
        if (description !== undefined && description !== pco.course_description) {
            pco.course_description = description;
            Object.assign(pco, describeEdit(req.user));
            await pco.save();
            hasAnyChanges = true;
        }

        // Update Course if other fields were provided
        const course = pco.Course;
        if (course) {
            let hasCourseChanges = false;
            if (code !== undefined && code !== course.course_no) { course.course_no = code; hasCourseChanges = true; }
            if (name !== undefined && name !== course.course_title) { course.course_title = name; hasCourseChanges = true; }
            if (credits !== undefined && String(credits) !== String(course.credit)) { course.credit = credits; hasCourseChanges = true; }
            if (contact !== undefined && contact !== course.contact_hrs) { course.contact_hrs = contact; hasCourseChanges = true; }
            if (classification !== undefined && classification !== course.classification) { course.classification = classification; hasCourseChanges = true; }
            if (cmo !== undefined && cmo !== course.cmo) { course.cmo = cmo; hasCourseChanges = true; }
            if (year !== undefined && year !== course.year_lvl) { course.year_lvl = year; hasCourseChanges = true; }
            if (sem !== undefined && sem !== course.term) { course.term = sem; hasCourseChanges = true; }

            if (hasCourseChanges) {
                await course.save();
                hasAnyChanges = true;
            }
        }

        if (hasAnyChanges) {
            await markOfferingModified(pco.pc_offering_id);
        }

        return res.json({ message: 'Successfully updated', description: pco.course_description });
    } catch (err) {
        console.error('updateCourseDetails error:', err);
        return res.status(500).json({ message: 'Internal server error', error: err.message });
    }
}

module.exports = { getCourseDetailsByPcOffering, updateCourseDetailsByPcOffering };
