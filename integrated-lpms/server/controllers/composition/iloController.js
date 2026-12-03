// controllers/iloController.js
const { Course, ProgramCourseOffering, CourseOutcome, IntendedLearningOutcome, Week } = require('../../models');
const {
    computeCourseScheduleMeta,
    resolveEffectiveWeekHours
} = require('../../utils/courseScheduleHelper');

async function getILOsByPcOffering(req, res) {
    try {
        const { pcId, revNum } = req.params;
        if (!pcId || !revNum) {
            return res.status(400).json({ message: 'pcId and revNum are required' });
        }

        // 1) Find the program course offering version and include course configuration details
        let pco = await ProgramCourseOffering.findOne({
            where: { pc_offering_id: pcId, revision_number: revNum },
            include: [{ model: Course, as: 'Course', attributes: ['course_id', 'course_no', 'credit', 'contact_hrs'] }]
        });
        if (!pco) {
            pco = await ProgramCourseOffering.findOne({
                where: { pc_offering_id: pcId },
                include: [{ model: Course, as: 'Course', attributes: ['course_id', 'course_no', 'credit', 'contact_hrs'] }]
            });
        }

        if (!pco) {
            return res.status(404).json({ message: 'Program course offering version not found' });
        }
        const course = pco.Course || {};

        // 2-3) Compute authoritative 18-week term schedule & hours (handles lab and non-lab offerings)
        const scheduleMeta = computeCourseScheduleMeta(course, pco);
        const {
            lecCredits,
            labCredits,
            lecContactHours,
            labContactHours,
            totalWeeklyHours: totalWeeklyContactHours,
            orientationHours: defaultOrientationHours,
            examWeekHours,
            totalExamHours,
            totalSemesterWeeks,
            totalSemesterHours,
            netTeachingHours,
            courseHasLab
        } = scheduleMeta;

        // 4) Get course outcomes specifically bound to this pc_offering_id
        const courseOutcomes = await CourseOutcome.findAll({
            where: { pc_offering_id: pcId },
            attributes: ['co_id', 'pc_offering_id', 'co_description'],
            order: [['co_id', 'ASC']]
        });

        const coIds = courseOutcomes.map(co => co.co_id);

        // 5) Get all Weeks and ILOs for those course outcomes
        const [weeks, ilos] = await Promise.all([
            coIds.length > 0
                ? Week.findAll({
                    where: { co_id: coIds },
                    attributes: ['week_id', 'co_id', 'hours'],
                    order: [['co_id', 'ASC'], ['week_id', 'ASC']]
                })
                : [],
            coIds.length > 0
                ? IntendedLearningOutcome.findAll({
                    where: { co_id: coIds },
                    attributes: ['ilo_id', 'co_id', 'description', 'is_orientation', 'hours', 'weeks'],
                    order: [['co_id', 'ASC'], ['ilo_id', 'ASC']]
                })
                : []
        ]);

        // Group weeks by Course Outcome
        const weeksByCo = {};
        for (const co of courseOutcomes) {
            weeksByCo[co.co_id] = [];
        }
        for (const week of weeks) {
            if (!weeksByCo[week.co_id]) weeksByCo[week.co_id] = [];
            weeksByCo[week.co_id].push(week);
        }

        // Group ILOs by Course Outcome
        const ilosByCo = {};
        for (const co of courseOutcomes) {
            ilosByCo[co.co_id] = [];
        }
        for (const ilo of ilos) {
            if (!ilosByCo[ilo.co_id]) ilosByCo[ilo.co_id] = [];
            const isOrientation = Boolean(ilo.is_orientation);
            const resolvedOrientHrs = scheduleMeta.hasCourseScheduleData
                ? defaultOrientationHours
                : (ilo.hours ? Number(ilo.hours) : defaultOrientationHours);
            ilosByCo[ilo.co_id].push({
                id: ilo.ilo_id,
                co_id: ilo.co_id,
                description: ilo.description,
                isOrientation: isOrientation,
                hours: isOrientation ? resolvedOrientHrs : (ilo.hours ? Number(ilo.hours) : 0),
                formattedWeekStr: isOrientation ? 'Week 1' : (ilo.weeks ? `Week ${ilo.weeks}` : '')
            });
        }

        // 6) Compute week span and total hours per Course Outcome based on Weeks table records
        //    Fixed 18-week term: CO1 Weeks 1-4, CO2 Weeks 5-8, Midterm Week 9, CO3 Weeks 10-13, CO4 Weeks 14-17, Final Week 18
        let currentWeek = 1;
        const resultCourseOutcomes = courseOutcomes.map((co, coIndex) => {
            const coWeeks = weeksByCo[co.co_id] || [];
            const weekCount = coWeeks.length;
            const coIlos = ilosByCo[co.co_id] || [];

            if (coIndex === 2 || currentWeek === 9) {
                if (currentWeek <= 9) currentWeek = 10;
            }

            let formattedWeekStr = '';
            if (weekCount > 0) {
                const startWeek = currentWeek;
                const endWeek = currentWeek + weekCount - 1;
                currentWeek = endWeek + 1;

                formattedWeekStr = startWeek === endWeek
                    ? `Week ${startWeek}`
                    : `Week ${startWeek}-${endWeek}`;
            }

            // Special case for Course Outcome 1 (which shares Week 1 with Course Orientation):
            // With-lab (5 hrs/wk): 2 hrs Orientation + 3 hrs CO1 Week 1 -> CO1 = 20 - 2 = 18 hrs
            // Non-lab  (3 hrs/wk): 1 hr Orientation + 2 hrs CO1 Week 1  -> CO1 = 12 - 1 = 11 hrs
            const orientationIlo = coIlos.find(i => i.isOrientation);
            const orientationDeduction = (coIndex === 0 || orientationIlo)
                ? (scheduleMeta.hasCourseScheduleData
                    ? defaultOrientationHours
                    : (orientationIlo ? Number(orientationIlo.hours) : defaultOrientationHours))
                : 0;

            const rawCoHours = weekCount * totalWeeklyContactHours;
            const coHours = Math.max(0, rawCoHours - orientationDeduction);

            return {
                co_id: co.co_id,
                pc_offering_id: co.pc_offering_id,
                description: co.co_description,
                weekCount: weekCount,
                hours: coHours,
                formattedWeekStr: formattedWeekStr,
                weeks: coWeeks.map((w, wIdx) => ({
                    week_id: w.week_id,
                    co_id: w.co_id,
                    hours: resolveEffectiveWeekHours({
                        weekHours: w.hours,
                        scheduleMeta,
                        isOrientation: false,
                        isFirstWeekOfCourse: coIndex === 0 && wIdx === 0 && orientationDeduction > 0
                    })
                })),
                ilos: coIlos
            };
        });

        return res.json({
            course: {
                course_id: course.course_id,
                course_no: course.course_no,
                courseHasLab: courseHasLab,
                lecCredits: lecCredits,
                labCredits: labCredits,
                lecContactHours: lecContactHours,
                labContactHours: labContactHours,
                weeklyContactHours: totalWeeklyContactHours,
                orientationHours: defaultOrientationHours,
                examWeekHours: examWeekHours,
                totalExamHours: totalExamHours,
                totalSemesterWeeks: totalSemesterWeeks,
                totalSemesterHours: totalSemesterHours,
                netTeachingHours: netTeachingHours
            },
            courseOutcomes: resultCourseOutcomes
        });
    } catch (err) {
        console.error('getILOsByPcOffering error', err);
        return res.status(500).json({ message: 'Internal server error' });
    }
}

module.exports = { getILOsByPcOffering };
