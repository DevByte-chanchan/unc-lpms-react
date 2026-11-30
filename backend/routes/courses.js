import { Router } from 'express';
import { Course, TosStatus, Comment, sequelize } from '../models/index.js';
import { getSeasonConfig, isLocked, getCourseDeadline } from '../config/season.js';
import { lockGuard } from '../middleware/lockGuard.js';

const router = Router();

router.get('/', async (req, res) => {
    const [courses, openComments] = await Promise.all([
        Course.findAll({
            include: [{ model: TosStatus, as: 'tosStatuses' }],
            order: [['code', 'ASC']]
        }),
        Comment.findAll({
            where: { resolved: false },
            attributes: ['courseCode', 'examPeriod']
        })
    ]);

    const openCountMap = {};
    openComments.forEach(c => {
        const key = `${c.courseCode}|${c.examPeriod}`;
        openCountMap[key] = (openCountMap[key] || 0) + 1;
    });
    
    const season = getSeasonConfig();
    
    const mapped = courses.map(course => {
        const statuses = course.tosStatuses || [];
        const midtermStatus = statuses.find(s => s.examPeriod === 'Midterm');
        const finalsStatus = statuses.find(s => s.examPeriod === 'Finals');
        
        const midtermApproved = midtermStatus && midtermStatus.status === 'approved';
        
        const midtermLock = isLocked('Midterm', season, course.learningPlanApproved, midtermApproved);
        const finalsLock = isLocked('Finals', season, course.learningPlanApproved, midtermApproved);
        
        return {
            ...course.toJSON(),
            reviewerRole: course.instructorIsProgramHead ? 'dean' : 'program-head',
            midtermLock,
            finalsLock,
            currentSeason: season,
            midtermTos: midtermStatus || null,
            finalsTos: finalsStatus || null,
            midtermOpenComments: openCountMap[`${course.code}|Midterm`] || 0,
            finalsOpenComments: openCountMap[`${course.code}|Finals`] || 0,
            midtermDeadline: getCourseDeadline(course.code, 'Midterm'),
            finalsDeadline: getCourseDeadline(course.code, 'Finals')
        };
    });

    const reviewerFilter = req.query?.reviewerRole;
    if (reviewerFilter === 'dean' || reviewerFilter === 'program-head') {
        return res.json(mapped.filter(c => c.reviewerRole === reviewerFilter));
    }

    res.json(mapped);
});

router.get('/:code', async (req, res) => {
    const course = await Course.findByPk(req.params.code, {
        include: [{ model: TosStatus, as: 'tosStatuses' }]
    });
    if (!course) return res.status(404).json({ error: 'Course not found' });
    
    const season = getSeasonConfig();
    const statuses = course.tosStatuses || [];
    const midtermStatus = statuses.find(s => s.examPeriod === 'Midterm');
    const finalsStatus = statuses.find(s => s.examPeriod === 'Finals');
    
    const midtermApproved = midtermStatus && midtermStatus.status === 'approved';
    const midtermLock = isLocked('Midterm', season, course.learningPlanApproved, midtermApproved);
    const finalsLock = isLocked('Finals', season, course.learningPlanApproved, midtermApproved);
    
    const payload = {
        ...course.toJSON(),
        reviewerRole: course.instructorIsProgramHead ? 'dean' : 'program-head',
        midtermLock,
        finalsLock,
        currentSeason: season,
        midtermTos: midtermStatus || null,
        finalsTos: finalsStatus || null
    };
    
    res.json(payload);
});

router.put('/:code', lockGuard, async (req, res) => {
    const course = await Course.findByPk(req.params.code);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    await sequelize.query(
        'UPDATE courses SET updated_at = NOW() WHERE code = ?',
        { replacements: [req.params.code] }
    );
    if (Object.keys(req.body).length > 0) {
        await course.update(req.body);
    }
    
    // return full course
    const updated = await Course.findByPk(req.params.code, {
        include: [{ model: TosStatus, as: 'tosStatuses' }]
    });
    
    const season = getSeasonConfig();
    const statuses = updated.tosStatuses || [];
    const midtermStatus = statuses.find(s => s.examPeriod === 'Midterm');
    const finalsStatus = statuses.find(s => s.examPeriod === 'Finals');
    const midtermApproved = midtermStatus && midtermStatus.status === 'approved';
    
    res.json({
        ...updated.toJSON(),
        reviewerRole: updated.instructorIsProgramHead ? 'dean' : 'program-head',
        midtermLock: isLocked('Midterm', season, updated.learningPlanApproved, midtermApproved),
        finalsLock: isLocked('Finals', season, updated.learningPlanApproved, midtermApproved),
        currentSeason: season,
        midtermTos: midtermStatus || null,
        finalsTos: finalsStatus || null
    });
});

export default router;
