'use strict';

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const db = require('../models');
const { writeAssessmentPdf } = require('../utils/tos/pdfGenerator');
const { TOS_UPLOAD_DIR } = require('../controllers/tos/tosAttachmentsController');
const { FIXED_ILO_PERCENTAGES, distributeItems } = require('../services/tos/tosService');
const { distributeCoPointsByHours, getAllowedCognitiveLevels, extractBloomTag } = require('../utils/tos/bloomUtils');

if (!fs.existsSync(TOS_UPLOAD_DIR)) {
  fs.mkdirSync(TOS_UPLOAD_DIR, { recursive: true });
}

async function ensureApprovedOfferingWithCurriculum(t, {
  courseId,
  courseNo,
  courseTitle,
  instructorUserId,
  instructorFacultyId,
  instructorName,
  academicPeriodId = 2,
  schoolYear = '2026-2027',
  semester = '1st Semester',
  approvedAt = new Date('2026-06-10T15:00:00Z'),
  courseDescription,
  coSpecs,
}) {
  const existing = await db.ProgramCourseOffering.findOne({
    where: { course_id: courseId, academic_period_id: academicPeriodId },
    transaction: t,
  });
  if (existing) return existing;

  const offering = await db.ProgramCourseOffering.create({
    course_id: courseId,
    program_id: 1, // BSIT
    dept_id: 3, // SCIS
    academic_period_id: academicPeriodId,
    school_year: schoolYear,
    semester,
    revision_number: 1,
    has_modifications: false,
    is_revision_incremented: false,
    approved_at: approvedAt,
    course_description: courseDescription,
  }, { transaction: t });

  const pcId = Number(offering.pc_offering_id);

  const assignment = await db.CourseOfferingAssignment.create({
    pc_offering_id: pcId,
    course_id: courseId,
    program_id: 1,
    academic_period_id: academicPeriodId,
    course_code: courseNo,
    course_name: courseTitle,
    year_level: 'SECOND YEAR',
    stakeholder_id: instructorUserId,
    faculty_id: instructorFacultyId,
    faculty_name: instructorName,
    contributors: [],
    sections: ['BSIT 2A'],
    status: 'Active',
    date_assigned: new Date('2026-06-01T08:00:00Z'),
    date_submitted: new Date('2026-06-05T09:00:00Z'),
    date_updated: approvedAt,
  }, { transaction: t });

  await db.AssignmentWorkflowLog.bulkCreate([
    { co_assign_id: assignment.co_assign_id, stakeholder_id: '2', actor_user_id: 2, actor_name: 'Kristine San Lorenzo', actor_role: 'PROGRAM_HEAD', action_type: 'ASSIGNED', is_viewed: true, createdAt: new Date('2026-06-01T08:00:00Z') },
    { co_assign_id: assignment.co_assign_id, stakeholder_id: String(instructorUserId), actor_user_id: instructorUserId, actor_name: instructorName, actor_role: 'INSTRUCTOR', action_type: 'SUBMITTED', is_viewed: true, createdAt: new Date('2026-06-05T09:00:00Z') },
    { co_assign_id: assignment.co_assign_id, stakeholder_id: '3', actor_user_id: 3, actor_name: 'Maria Santos', actor_role: 'LIBRARY_DIRECTOR', action_type: 'ACCEPTED', is_viewed: true, createdAt: new Date('2026-06-07T10:00:00Z') },
    { co_assign_id: assignment.co_assign_id, stakeholder_id: '2', actor_user_id: 2, actor_name: 'Kristine San Lorenzo', actor_role: 'PROGRAM_HEAD', action_type: 'ACCEPTED', is_viewed: true, createdAt: new Date('2026-06-08T14:00:00Z') },
    { co_assign_id: assignment.co_assign_id, stakeholder_id: '5', actor_user_id: 5, actor_name: 'Edrian Lait', actor_role: 'DEAN', action_type: 'ACCEPTED', is_viewed: true, createdAt: approvedAt },
  ], { transaction: t });

  for (let coIdx = 0; coIdx < coSpecs.length; coIdx++) {
    const spec = coSpecs[coIdx];
    const coRow = await db.CourseOutcome.create({
      pc_offering_id: pcId,
      co_description: spec.description,
    }, { transaction: t });

    if (coIdx === 0) {
      await db.IntendedLearningOutcome.create({
        co_id: coRow.co_id,
        description: "Cite the value and relevance of the University's and the College's VMO as related to the course",
        hours: 2,
        weeks: 0.4,
        assessment_tool: null,
        is_orientation: true,
        prelim_weight: 0,
        midterm_weight: 0,
        semi_weight: 0,
        final_weight: 0,
        ied_level: 'I',
      }, { transaction: t });
    }

    const weightsKey = ['prelim_weight', 'midterm_weight', 'semi_weight', 'final_weight'][coIdx] || 'midterm_weight';
    for (let i = 0; i < spec.ilos.length; i++) {
      const ilo = spec.ilos[i];
      await db.IntendedLearningOutcome.create({
        co_id: coRow.co_id,
        description: ilo.description,
        hours: ilo.hours,
        weeks: Number((ilo.hours / 5).toFixed(2)),
        assessment_tool: ilo.assessmentTool,
        is_orientation: false,
        prelim_weight: weightsKey === 'prelim_weight' ? FIXED_ILO_PERCENTAGES[i] : 0,
        midterm_weight: weightsKey === 'midterm_weight' ? FIXED_ILO_PERCENTAGES[i] : 0,
        semi_weight: weightsKey === 'semi_weight' ? FIXED_ILO_PERCENTAGES[i] : 0,
        final_weight: weightsKey === 'final_weight' ? FIXED_ILO_PERCENTAGES[i] : 0,
        target: '90% of students will score at least 60%',
        ied_level: i === 0 ? 'I' : i === 1 ? 'E' : 'D',
      }, { transaction: t });
    }

    // Create unique Topics once per CO, then distribute Weeks + Subtopics cleanly across 4 weeks
    const createdTopics = [];
    for (const topicSpec of (spec.topics || [])) {
      const topic = await db.Topic.create({
        course_id: courseId,
        title: topicSpec.title,
      }, { transaction: t });
      createdTopics.push({ topic, subtopics: topicSpec.subtopics || [] });
    }
    for (let w = 0; w < 4; w++) {
      const wk = await db.Week.create({ co_id: coRow.co_id, hours: 5.0 }, { transaction: t });
      const entry = createdTopics[w];
      if (entry) {
        for (let sIdx = 0; sIdx < entry.subtopics.length; sIdx++) {
          await db.Subtopic.create({
            week_id: wk.week_id,
            topic_id: entry.topic.topic_id,
            title: entry.subtopics[sIdx],
            sequence_order: sIdx + 1,
            is_orientation: false,
            estimated_minutes: 60,
          }, { transaction: t });
        }
      }
    }
  }

  return offering;
}

async function seedTosAssessmentBundle(t, {
  pcOfferingId,
  courseCode,
  courseName,
  examPeriod = 'Midterm',
  totalPoints = 60,
  status = 'approved',
  assessmentName = 'Midterm Examination',
  assessmentFormat = 'written',
  outputSpec = null,
  deadlineOverride = null,
  submittedAt = null,
  returnedAt = null,
  approvedAt = null,
  returnCount = 0,
  returnDates = [],
  submittedByUserId = null,
  reviewedByUserId = null,
  reviewedByRole = null,
  reviewedByName = null,
  seedContent = true,
  seedAlignment = false,
  seedHistoryComments = [],
}) {
  const existing = await db.TosStatus.findOne({
    where: { pc_offering_id: pcOfferingId, exam_period: examPeriod },
    transaction: t,
  });
  if (existing) return existing;

  // Load CO1-CO2 (or CO3-CO4) for this offering using transaction-safe queries
  const allCos = await db.CourseOutcome.findAll({
    where: { pc_offering_id: pcOfferingId },
    include: [
      { model: db.IntendedLearningOutcome, as: 'ilos', where: { is_orientation: false }, required: false },
      {
        model: db.Week,
        as: 'weeks',
        required: false,
        include: [
          {
            model: db.Subtopic,
            as: 'subtopics',
            where: { is_orientation: false },
            required: false,
            include: [{ model: db.Topic, as: 'topic', attributes: ['title'] }],
          },
        ],
      },
    ],
    order: [['co_id', 'ASC']],
    transaction: t,
  });

  const targetIndices = examPeriod === 'Finals' ? [2, 3] : [0, 1];
  const scopedCos = allCos.filter((_, idx) => targetIndices.includes(idx));
  const resolvedFormat = (examPeriod === 'Finals' && ['written', 'output', 'mixed'].includes(assessmentFormat))
    ? assessmentFormat
    : 'written';

  // Compute CO graded hours & CO-hour-weighted point splits (matches frontend & tosService formula)
  const coMeta = scopedCos.map((coRow, cIdx) => {
    const coCode = `CO${targetIndices[cIdx] + 1}`;
    const sortedIlos = [...(coRow.ilos || [])].sort((a, b) => Number(a.ilo_id) - Number(b.ilo_id));
    const totalCoWeekHours = (coRow.weeks || []).reduce((s, w) => s + (Number(w.hours) || 0), 0);
    const defaultIloHours = sortedIlos.length > 0 && totalCoWeekHours > 0
      ? Number((totalCoWeekHours / sortedIlos.length).toFixed(1))
      : 6;
    const hoursList = sortedIlos.map((iloRow) => (
      iloRow.hours != null && Number(iloRow.hours) > 0 ? Number(iloRow.hours) : defaultIloHours
    ));
    const coHours = hoursList.reduce((s, h) => s + h, 0);
    return { coRow, coCode, sortedIlos, hoursList, coHours };
  });

  const coPointSplits = distributeCoPointsByHours(totalPoints, coMeta.map((m) => m.coHours));

  // Build iloModes map for Finals Mixed mode (Preset 1: ILO1 Written · ILO2 & ILO3 Output)
  const iloModesById = {};
  if (resolvedFormat === 'mixed') {
    for (const m of coMeta) {
      m.sortedIlos.forEach((iloRow, iIdx) => {
        iloModesById[String(iloRow.ilo_id)] = iIdx === 0 ? 'written' : 'output';
      });
    }
  }

  const resolvedOutputSpec = (resolvedFormat === 'output' || resolvedFormat === 'mixed')
    ? (outputSpec || {
      title: `${courseCode} Final Prototype & Design Defense`,
      instructionMode: 'text',
      instructions: `Submit a working prototype and design documentation for ${courseName}, demonstrating the covered Finals learning outcomes. Present and defend your design decisions during the scheduled evaluation session.`,
      instructionAttachmentId: null,
      scoringMethod: 'analytic',
      rubricAttachmentId: null,
      scaleLevels: 3,
    })
    : null;

  const statusRow = await db.TosStatus.create({
    pc_offering_id: pcOfferingId,
    exam_period: examPeriod,
    assessment_name: assessmentName,
    assessment_format: resolvedFormat,
    ilo_modes_json: resolvedFormat === 'mixed' ? JSON.stringify(iloModesById) : null,
    output_spec_json: resolvedOutputSpec ? JSON.stringify(resolvedOutputSpec) : null,
    deadline_override: deadlineOverride,
    status,
    submitted_at: submittedAt,
    returned_at: returnedAt,
    approved_at: approvedAt,
    return_count: returnCount,
    return_dates: JSON.stringify(returnDates),
    submitted_by_user_id: submittedByUserId,
    reviewed_by_user_id: reviewedByUserId,
    reviewed_by_role: reviewedByRole,
    reviewed_by_name: reviewedByName,
  }, { transaction: t });

  for (let cIdx = 0; cIdx < coMeta.length; cIdx++) {
    const { coRow, coCode, sortedIlos, hoursList } = coMeta[cIdx];
    const coTotalPts = coPointSplits[cIdx] || 0;
    const pcts = sortedIlos.map((_, i) => FIXED_ILO_PERCENTAGES[i] ?? Math.round(100 / Math.max(1, sortedIlos.length)));
    const iloCounts = distributeItems(coTotalPts, hoursList, pcts);

    await db.TosOutcomeConfig.create({
      pc_offering_id: pcOfferingId,
      co_id: coRow.co_id,
      exam_period: examPeriod,
      total_items: coTotalPts,
    }, { transaction: t });

    const topicTitles = [...new Set(
      (coRow.weeks || []).flatMap((w) => (w.subtopics || []).map((s) => s.topic?.title || s.title)).filter(Boolean)
    )];

    for (let iIdx = 0; iIdx < sortedIlos.length; iIdx++) {
      const iloRow = sortedIlos[iIdx];
      const iloPts = iloCounts[iIdx] || 1;
      const iloNum = iIdx + 1;
      const iloMode = resolvedFormat === 'output'
        ? 'output'
        : resolvedFormat === 'mixed'
          ? (iloModesById[String(iloRow.ilo_id)] || 'written')
          : 'written';

      await db.TosIloConfig.create({
        pc_offering_id: pcOfferingId,
        ilo_id: iloRow.ilo_id,
        exam_period: examPeriod,
        items: iloPts,
      }, { transaction: t });

      if (!seedContent) continue;

      const { bloomLevel, cleanDescription } = extractBloomTag(iloRow.description || '', iloRow.bloom_level || null);
      const allowedLevels = getAllowedCognitiveLevels({ bloomLevel, iloNumber: iloNum, ied_level: iloRow.ied_level });
      const lowLvl = allowedLevels[0] || 'Remembering';
      const highLvl = allowedLevels[allowedLevels.length - 1] || lowLvl;
      const splitA = Math.ceil(iloPts / 2);
      const splitB = Math.max(0, iloPts - splitA);

      if (iloMode === 'output') {
        const topicFocus = topicTitles[iIdx % Math.max(1, topicTitles.length)] || courseName;
        await db.TosAssessmentItem.create({
          pc_offering_id: pcOfferingId,
          exam_period: examPeriod,
          ilo_id: iloRow.ilo_id,
          mode_bucket: 'output',
          attachment_id: null,
          source: 'builder',
          item_type: 'output_criterion',
          details_json: JSON.stringify({
            sortOrder: cIdx * 3 + iIdx,
            criterionName: `${coCode} · ${topicFocus}`,
            description: cleanDescription || `Demonstrates mastery of ${topicFocus} aligned with ${coCode} ILO${iloNum}.`,
            levels: [],
          }),
          instruction: `${coCode} · ${topicFocus}`,
          points: iloPts,
          span: 1,
          cognitive_level: highLvl,
        }, { transaction: t });
      } else if (iloNum === 1) {
        // Seed in-app objective questions (Multiple Choice + True/False)
        for (let q = 0; q < iloPts; q++) {
          const isFirstHalf = q < splitA;
          const topicFocus = topicTitles[q % Math.max(1, topicTitles.length)] || courseName;
          await db.TosAssessmentItem.create({
            pc_offering_id: pcOfferingId,
            exam_period: examPeriod,
            ilo_id: iloRow.ilo_id,
            mode_bucket: 'written',
            attachment_id: null,
            source: 'builder',
            item_type: isFirstHalf ? 'multiple_choice' : 'true_false',
            details_json: JSON.stringify(
              isFirstHalf
                ? {
                  sortOrder: q,
                  choices: [
                    `Core principle of ${topicFocus} directly supporting ${coCode}.`,
                    'An unrelated legacy administrative process.',
                    'An optional visual formatting convention only.',
                    'A deprecated hardware macro outside course scope.',
                  ],
                  answerKey: 'A',
                }
                : {
                  sortOrder: q,
                  answerKey: 'True',
                  tfModified: false,
                }
            ),
            instruction: isFirstHalf
              ? `Which option accurately identifies the foundational role of ${topicFocus} in ${courseName}?`
              : `True or False: Understanding ${topicFocus} is essential to achieving ${coCode} in ${courseName}.`,
            points: 1,
            span: 1,
            cognitive_level: isFirstHalf ? lowLvl : highLvl,
          }, { transaction: t });
        }
      } else {
        // Seed uploaded assessment PDF + point breakdown rows (verifiable in DocumentViewer & AI Alignment)
        const rowsSpec = splitB > 0
          ? [
            { ref: `${coCode} ILO${iloNum} Part A (${lowLvl})`, points: splitA, cognitiveLevel: lowLvl },
            { ref: `${coCode} ILO${iloNum} Part B (${highLvl})`, points: splitB, cognitiveLevel: highLvl },
          ]
          : [
            { ref: `${coCode} ILO${iloNum} Assessment (${highLvl})`, points: splitA, cognitiveLevel: highLvl },
          ];
        const safeFile = `seed-${pcOfferingId}-${examPeriod.toLowerCase()}-${coCode.toLowerCase()}-ilo${iloNum}.pdf`;
        const fullDiskPath = path.join(TOS_UPLOAD_DIR, safeFile);
        const bytes = writeAssessmentPdf(fullDiskPath, {
          courseCode,
          courseName,
          examPeriod,
          co: coCode,
          coDescription: coRow.co_description,
          iloNumber: iloNum,
          iloDescription: cleanDescription || iloRow.description,
          assessmentTool: iloRow.assessment_tool || 'Rubric-Based Assessment',
          topicsRaw: topicTitles,
          type: 'non-objective',
          rowsToCreate: rowsSpec,
        });

        const att = await db.TosIloAttachment.create({
          pc_offering_id: pcOfferingId,
          exam_period: examPeriod,
          ilo_id: iloRow.ilo_id,
          mode_bucket: 'written',
          filename: `${courseCode}_${examPeriod}_${coCode}_ILO${iloNum}_Assessment.pdf`,
          filepath: safeFile,
          type: 'non-objective',
          role: 'assessment',
          size: bytes,
          uploaded_by_user_id: submittedByUserId,
        }, { transaction: t });

        for (let rIdx = 0; rIdx < rowsSpec.length; rIdx++) {
          await db.TosAssessmentItem.create({
            pc_offering_id: pcOfferingId,
            exam_period: examPeriod,
            ilo_id: iloRow.ilo_id,
            mode_bucket: 'written',
            attachment_id: att.id,
            source: 'file',
            item_type: null,
            details_json: JSON.stringify({ sortOrder: rIdx }),
            instruction: rowsSpec[rIdx].ref,
            points: rowsSpec[rIdx].points,
            span: 1,
            cognitive_level: rowsSpec[rIdx].cognitiveLevel,
          }, { transaction: t });
        }
      }

      if (seedAlignment) {
        const alignPayload = {
          model: 'pre-submit-verified',
          source: 'pre-submit',
          overallStatus: 'aligned',
          summary: `${coCode} ILO${iloNum} aligns with course outcomes, syllabus topics, and Bloom's cognitive levels (${allowedLevels.join(', ')}).`,
          categories: { co: 'aligned', ilo: 'aligned', topics: 'aligned', bloom: 'aligned', scoring: 'aligned' },
          categoryNotes: {
            co: `Matches ${coCode} scope.`,
            ilo: `Directly assesses ILO${iloNum}.`,
            topics: 'Covers approved Learning Plan topics.',
            bloom: `Strictly within ${allowedLevels.join(', ')}.`,
            scoring: `${iloPts} / ${iloPts} pts allocated accurately.`,
          },
          findings: [],
          checkedAt: (submittedAt || new Date()).toISOString(),
        };
        await db.TosAlignmentResult.create({
          pc_offering_id: pcOfferingId,
          exam_period: examPeriod,
          ilo_id: iloRow.ilo_id,
          scope: 'ilo',
          attachment_id: null,
          content_hash: 'pre-submit',
          overall_status: 'aligned',
          result_json: JSON.stringify(alignPayload),
        }, { transaction: t });
      }
    }
  }

  for (const c of seedHistoryComments) {
    await db.TosComment.create({
      pc_offering_id: pcOfferingId,
      exam_period: examPeriod,
      co: c.co || 'CO1',
      ilo: c.ilo || 'ILO2',
      cognitive_level: c.cognitiveLevel || 'Applying',
      item_number: c.itemNumber || 'Part A',
      type: c.type || 'Alignment',
      body: c.body,
      resolved: Boolean(c.resolved),
      return_number: Number(c.returnNumber || 1),
      author_user_id: c.authorUserId || reviewedByUserId,
      author_name: c.authorName || reviewedByName,
      author_role: c.authorRole || reviewedByRole,
    }, { transaction: t });
  }

  return statusRow;
}

async function seedTosSamples(transaction = null) {
  const run = async (t) => {
    // Per-offering / per-period idempotency is enforced inside ensureApprovedOfferingWithCurriculum & seedTosAssessmentBundle

    // 1. Seed FormSetting for TOS Export header
    await db.FormSetting.bulkCreate([
      {
        form_key: 'tos',
        doc_control_no: 'UNC-FM-VPAA-06',
        revision_no: '01',
        effectivity: 'June 2026',
        updated_by_name: 'Carlos Garcia',
      },
    ], { transaction: t, ignoreDuplicates: true });

    // 2. Link Instructor login for already-seeded SCIS faculty Juan Dela Cruz (Regular Instructor -> Program Head flow)
    let juanUser = await db.User.findOne({ where: { email: 'juan.delacruz@unc.edu.ph' }, transaction: t });
    if (!juanUser) {
      const hash = await bcrypt.hash('12345678', 10);
      juanUser = await db.User.create({
        name: 'Juan Dela Cruz',
        email: 'juan.delacruz@unc.edu.ph',
        password_hash: hash,
        role: 'Instructor',
        roles: ['Instructor'],
        active_role: 'Instructor',
        faculty_id: 4,
        status: 'Active',
        is_active: true,
      }, { transaction: t });
    }

    // 3. Seed approved BIT205 offering in active term (SY 2026-2027) for Regular Instructor Juan Dela Cruz -> Program Head Kristine
    const bit205Offering = await ensureApprovedOfferingWithCurriculum(t, {
      courseId: 7,
      courseNo: 'BIT205',
      courseTitle: 'Data Structures and Algorithms',
      instructorUserId: juanUser.user_id,
      instructorFacultyId: 4,
      instructorName: 'Juan Dela Cruz',
      courseDescription: 'Covers linear and non-linear data structures, algorithm complexity analysis, recursion, trees, graphs, sorting, and searching techniques.',
      coSpecs: [
        {
          description: 'CO1: [ANALYZING] Analyze algorithm time and space complexity and apply linear data structures to solve computational problems.',
          ilos: [
            { description: '[UNDERSTANDING] Identify asymptotic notations and properties of arrays, linked lists, stacks, and queues.', hours: 6, assessmentTool: 'Objective Type Quiz' },
            { description: '[APPLYING] Implement stack and queue operations to process real-world sequential workflows.', hours: 6, assessmentTool: 'Practical Coding Lab' },
            { description: '[ANALYZING] Evaluate memory and runtime trade-offs across linear data structures for a given specification.', hours: 6, assessmentTool: 'Algorithm Benchmark Report' },
          ],
          topics: [
            { title: 'Asymptotic Complexity & Big-O Analysis', subtopics: ['Best, Average, and Worst-Case Growth', 'Recurrence Relations'] },
            { title: 'Arrays & Linked Lists', subtopics: ['Singly and Doubly Linked Lists', 'Memory Layout & Pointer Traversal'] },
            { title: 'Stacks & Queues', subtopics: ['LIFO/FIFO Applications', 'Circular and Priority Queues'] },
          ],
        },
        {
          description: 'CO2: [CREATING] Design hierarchical tree structures and hashing schemes for efficient search and retrieval.',
          ilos: [
            { description: '[UNDERSTANDING] Explain binary trees, BST invariants, AVL balancing, and hash collision strategies.', hours: 6, assessmentTool: 'Objective Type Quiz' },
            { description: '[APPLYING] Construct balanced binary search trees and open-addressing hash tables.', hours: 7, assessmentTool: 'Tree & Hash Implementation Task' },
            { description: '[CREATING] Design an indexed retrieval module selecting optimal tree and hashing structures.', hours: 7, assessmentTool: 'Mini Indexing Project' },
          ],
          topics: [
            { title: 'Binary Trees & Traversals', subtopics: ['In-order, Pre-order, Post-order', 'Expression Trees'] },
            { title: 'Balanced Search Trees', subtopics: ['BST Insertion & Deletion', 'AVL Rotations'] },
            { title: 'Hashing & Collision Resolution', subtopics: ['Hash Functions', 'Chaining vs Linear Probing'] },
          ],
        },
        {
          description: 'CO3: [APPLYING] Apply graph representations and traversal algorithms to model networked systems.',
          ilos: [
            { description: '[UNDERSTANDING] Distinguish directed, undirected, weighted graphs and adjacency representations.', hours: 6, assessmentTool: 'Objective Type Quiz' },
            { description: '[APPLYING] Implement BFS, DFS, and shortest-path algorithms on weighted networks.', hours: 7, assessmentTool: 'Graph Traversal Lab' },
            { description: '[CREATING] Design a route optimization prototype using Dijkstra and minimum spanning trees.', hours: 7, assessmentTool: 'Network Routing Project' },
          ],
          topics: [
            { title: 'Graph Representations & Traversals', subtopics: ['Adjacency Matrix vs List', 'BFS & DFS'] },
            { title: 'Shortest Paths & MST', subtopics: ['Dijkstra Algorithm', 'Kruskal & Prim MST'] },
          ],
        },
        {
          description: 'CO4: [CREATING] Synthesize sorting, searching, and dynamic programming strategies for complex problem solving.',
          ilos: [
            { description: '[UNDERSTANDING] Compare divide-and-conquer sorting algorithms and dynamic programming principles.', hours: 6, assessmentTool: 'Objective Type Quiz' },
            { description: '[ANALYZING] Analyze recursive and memoized solutions for combinatorial optimization tasks.', hours: 7, assessmentTool: 'Optimization Case Analysis' },
            { description: '[CREATING] Create an end-to-end algorithmic solution demonstrating optimal time-space performance.', hours: 7, assessmentTool: 'Capstone Algorithm Defense' },
          ],
          topics: [
            { title: 'Sorting & Divide-and-Conquer', subtopics: ['Merge Sort & Quick Sort', 'Heap Sort'] },
            { title: 'Greedy & Dynamic Programming', subtopics: ['Memoization vs Tabulation', 'Knapsack & Scheduling'] },
          ],
        },
      ],
    });

    // Seed BIT205 Midterm TOS as PENDING (ready for Program Head Kristine San Lorenzo!)
    await seedTosAssessmentBundle(t, {
      pcOfferingId: bit205Offering.pc_offering_id,
      courseCode: 'BIT205',
      courseName: 'Data Structures and Algorithms',
      examPeriod: 'Midterm',
      totalPoints: 60,
      status: 'pending',
      assessmentName: 'Midterm Examination — Data Structures & Trees',
      submittedAt: new Date('2026-08-12T09:30:00Z'),
      submittedByUserId: juanUser.user_id,
      seedContent: true,
      seedAlignment: true,
    });

    // 4. (Removed legacy 1st-Sem BIT202 Software Engineering offering — Software Engineering is BIT324L in 2nd Semester.)

    // 5. Seed existing BIT313L Offering #1 (SY 2025-2026 Closed, Approved LP) as APPROVED Midterm + Finals Mixed TOS with real History Log
    const bit313Past = await db.ProgramCourseOffering.findByPk(1, { transaction: t });
    if (bit313Past && bit313Past.approved_at) {
      await seedTosAssessmentBundle(t, {
        pcOfferingId: 1,
        courseCode: 'BIT313L',
        courseName: 'Human and Computer Interaction',
        examPeriod: 'Midterm',
        totalPoints: 60,
        status: 'approved',
        assessmentName: 'Midterm Examination — HCI Principles & UCD',
        submittedAt: new Date('2025-08-10T09:00:00Z'),
        returnedAt: new Date('2025-08-12T14:00:00Z'),
        approvedAt: new Date('2025-08-15T16:30:00Z'),
        returnCount: 1,
        returnDates: ['2025-08-12T14:00:00.000Z'],
        submittedByUserId: 2,
        reviewedByUserId: 5,
        reviewedByRole: 'Dean',
        reviewedByName: 'Edrian Lait',
        seedContent: true,
        seedAlignment: true,
        seedHistoryComments: [
          {
            co: 'CO1',
            ilo: 'ILO2',
            cognitiveLevel: 'Applying',
            itemNumber: 'Part A',
            type: 'Bloom Alignment',
            body: 'Clarify the UI heuristic checklist scoring rubric criteria so Applying and Analyzing point splits are explicit.',
            resolved: true,
            returnNumber: 1,
            authorUserId: 5,
            authorName: 'Edrian Lait',
            authorRole: 'Dean',
          },
          {
            co: 'CO2',
            ilo: 'ILO3',
            cognitiveLevel: 'Creating',
            itemNumber: 'Part B',
            type: 'Rubric & Deliverables',
            body: 'Include explicit ISO 9241-210 UCD deliverables in the wireframe presentation rubric.',
            resolved: true,
            returnNumber: 1,
            authorUserId: 5,
            authorName: 'Edrian Lait',
            authorRole: 'Dean',
          },
        ],
      });

      await seedTosAssessmentBundle(t, {
        pcOfferingId: 1,
        courseCode: 'BIT313L',
        courseName: 'Human and Computer Interaction',
        examPeriod: 'Finals',
        totalPoints: 60,
        status: 'approved',
        assessmentName: 'Final Examination & Prototype Defense',
        assessmentFormat: 'mixed',
        outputSpec: {
          title: 'Interactive Front-End Prototype & Usability Defense',
          instructionMode: 'text',
          instructions: '1. Deliver a functional front-end prototype addressing usability heuristics.\n2. Submit a concise usability testing summary.\n3. Defend your design decisions during the Finals presentation.',
          instructionAttachmentId: null,
          scoringMethod: 'analytic',
          rubricAttachmentId: null,
          scaleLevels: 3,
        },
        submittedAt: new Date('2025-10-12T09:00:00Z'),
        approvedAt: new Date('2025-10-16T15:00:00Z'),
        returnCount: 0,
        returnDates: [],
        submittedByUserId: 2,
        reviewedByUserId: 5,
        reviewedByRole: 'Dean',
        reviewedByName: 'Edrian Lait',
        seedContent: true,
        seedAlignment: true,
      });
    }

    // 6. Seed existing BIT213L (OOP) offerings: Rev 1 (Past Approved) -> Approved TOS; Rev 2 (Active Approved LP) -> Draft TOS
    const oopOfferings = await db.ProgramCourseOffering.findAll({
      where: { course_id: 3 },
      order: [['revision_number', 'ASC']],
      transaction: t,
    });
    const oopRev1 = oopOfferings.find((o) => Number(o.revision_number) === 1);
    const oopRev2 = oopOfferings.find((o) => Number(o.revision_number) === 2);

    if (oopRev1 && oopRev1.approved_at) {
      await seedTosAssessmentBundle(t, {
        pcOfferingId: oopRev1.pc_offering_id,
        courseCode: 'BIT213L',
        courseName: 'Object-Oriented Programming',
        examPeriod: 'Midterm',
        totalPoints: 60,
        status: 'approved',
        assessmentName: 'Midterm Examination — OOP Pillars & Interfaces',
        submittedAt: new Date('2025-08-08T10:00:00Z'),
        approvedAt: new Date('2025-08-14T11:20:00Z'),
        returnCount: 0,
        returnDates: [],
        submittedByUserId: 2,
        reviewedByUserId: 5,
        reviewedByRole: 'Dean',
        reviewedByName: 'Edrian Lait',
        seedContent: true,
        seedAlignment: true,
      });
    }

    if (oopRev2 && oopRev2.approved_at) {
      await seedTosAssessmentBundle(t, {
        pcOfferingId: oopRev2.pc_offering_id,
        courseCode: 'BIT213L',
        courseName: 'Object-Oriented Programming',
        examPeriod: 'Midterm',
        totalPoints: 60,
        status: 'draft',
        assessmentName: 'Midterm Examination — OOP & Polymorphism',
        submittedByUserId: 2,
        seedContent: false,
        seedAlignment: false,
      });
    }

    console.log('[db:seed:tos] Seeded TOS samples (BIT205 Pending w/ COAEP Bloom tags, BIT213L Rev2 Draft, BIT313L Midterm + Finals Mixed Approved, BIT213L Rev1 Approved).');
    return { skipped: false };
  };

  if (transaction) {
    return run(transaction);
  }
  return db.sequelize.transaction(run);
}

module.exports = { seedTosSamples };
