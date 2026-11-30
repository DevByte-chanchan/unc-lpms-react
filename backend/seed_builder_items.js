/**
 * Constructively aligned in-app authored questions and tasks for seeded courses.
 * Demonstrates all objective types (Multiple Choice, Modified True/False, Identification,
 * Matching Type, Enumeration) and non-objective scoring methods (Analytic Rubric,
 * Holistic Rubric, Points + Answer Guide) alongside PDF-based ILOs.
 *
 * Keyed by: courseCode -> co -> iloIndex (0 = ILO1, 1 = ILO2, 2 = ILO3)
 */
export const BUILDER_SEED_ITEMS = {
    BSCS313L: {
        CO1: {
            // ILO1 (3 pts): Objective-Type Written Exam — Remembering / Understanding
            0: [
                {
                    itemType: 'multiple_choice',
                    instruction: 'In Human-Computer Interaction, what best describes the primary purpose of a well-designed conceptual model?',
                    points: 1,
                    cognitiveLevel: 'Remembering',
                    details: {
                        choices: [
                            'To increase visual decoration regardless of task workflow',
                            'To help users form an accurate mental model of how a system operates',
                            'To hide all system feedback during user actions',
                            'To replace user research with developer assumptions'
                        ],
                        answerKey: 'B'
                    }
                },
                {
                    itemType: 'true_false',
                    instruction: 'The gap between a user perceiving the state of a system and interpreting whether their goal was met is called the Gulf of Execution.',
                    points: 1,
                    cognitiveLevel: 'Understanding',
                    details: {
                        choices: ['True', 'False'],
                        answerKey: 'False',
                        tfModified: true,
                        correction: 'Gulf of Evaluation'
                    }
                },
                {
                    itemType: 'identification',
                    instruction: 'What cognitive psychology term refers to a user\'s internal representation of how an interactive system works based on prior experience?',
                    points: 1,
                    cognitiveLevel: 'Remembering',
                    details: {
                        choices: [],
                        answerKey: 'Mental model',
                        acceptedAnswers: ['Mental model', 'Mental models']
                    }
                }
            ],
            // ILO2 (6 pts): Persona & Empathy Map Rubric — Applying / Analyzing
            1: [
                {
                    itemType: 'non_objective_task',
                    instruction: 'Scenario:\nA university library conducted contextual inquiry interviews with 12 undergraduate students about reserving group study rooms. Students reported arriving on campus only to find rooms occupied, spending 10–15 minutes navigating an outdated desktop kiosk, and struggling to coordinate group availability between back-to-back classes because mobile room status is not visible in real time.\n\nTask:\n1. Construct one actionable User Persona based strictly on these findings, detailing goals, key pain points, and usage context.\n2. Build a four-quadrant Empathy Map (Says, Thinks, Does, Feels) grounded in the student research summary.\n3. State two concrete UI design implications derived from your analysis.',
                    points: 6,
                    cognitiveLevel: 'Analyzing',
                    details: {
                        title: 'Campus Library Study Room Persona & Empathy Map',
                        subtype: 'Diagram / Design',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'analytic',
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [
                            {
                                name: 'Persona Grounding & Specificity',
                                description: 'User goals, pain points, and behaviors directly reflect the research findings.',
                                points: 2,
                                levels: [
                                    { label: 'Exemplary', desc: 'All goals, pain points, and behaviors accurately synthesize the scenario with zero unsupported assumptions.' },
                                    { label: 'Proficient', desc: 'Captures most scenario findings accurately with minor generic attributes.' },
                                    { label: 'Developing', desc: 'Omits key research findings or relies mainly on invented assumptions.' }
                                ]
                            },
                            {
                                name: 'Empathy Map Analysis',
                                description: 'All four quadrants clearly distinguish external actions from internal thoughts and emotions.',
                                points: 2,
                                levels: [
                                    { label: 'Exemplary', desc: 'Says, Thinks, Does, and Feels quadrants are distinct, thorough, and clearly tied to booking friction.' },
                                    { label: 'Proficient', desc: 'All quadrants are completed, though some entries overlap between thinking and feeling.' },
                                    { label: 'Developing', desc: 'One or more quadrants are incomplete or loosely connected to the scenario.' }
                                ]
                            },
                            {
                                name: 'Actionable UI Design Insights',
                                description: 'Translates user research into concrete, testable interface requirements.',
                                points: 2,
                                levels: [
                                    { label: 'Exemplary', desc: 'Both design implications directly solve specific user pain points (e.g., real-time mobile availability).' },
                                    { label: 'Proficient', desc: 'Design implications relate to the scenario but remain somewhat broad.' },
                                    { label: 'Developing', desc: 'Implications are vague or disconnected from the analyzed user findings.' }
                                ]
                            }
                        ],
                        holisticLevels: [],
                        rubricAttachmentId: null,
                        answerGuide: ''
                    }
                }
            ]
            // ILO3 (16 pts) stays as uploaded BSCS313L_Performance_Rubric.pdf to demonstrate uploaded document workflow
        },
        CO2: {
            // ILO1 (3 pts): Objective-Type Assessment — Matching Type (Understanding)
            0: [
                {
                    itemType: 'matching',
                    instruction: 'Match each User-Centered Design or Nielsen Usability Heuristic concept in Column A with its correct description in Column B.',
                    points: 3,
                    cognitiveLevel: 'Understanding',
                    details: {
                        pairs: [
                            { prompt: 'Visibility of system status', answer: 'Keeps users informed through timely, clear feedback on ongoing actions' },
                            { prompt: 'ISO 9241-210 iterative design', answer: 'Refines UI solutions repeatedly based on user-centered evaluation results' },
                            { prompt: 'Consistency and standards', answer: 'Follows familiar platform conventions so users do not guess terminology' }
                        ],
                        distractors: ['Maximizes decorative animations across every screen'],
                        pointsPerPair: 1
                    }
                }
            ],
            // ILO2 (6 pts): Heuristic & Wireframe Analysis Rubric — Holistic Rubric (Applying)
            1: [
                {
                    itemType: 'non_objective_task',
                    instruction: 'Scenario:\nA college course-enrollment wireframe shows a single form with 18 unlabeled input fields, a red "Submit" button placed beside an identical red "Reset All" button, and an error banner that only states "Invalid input — code 42" after submission.\n\nTask:\n1. Identify three specific Nielsen usability heuristic violations present in this wireframe.\n2. Sketch or outline a revised low-fidelity wireframe flow that resolves all three issues with clear visual hierarchy and error prevention.',
                    points: 6,
                    cognitiveLevel: 'Applying',
                    details: {
                        title: 'Enrollment Wireframe Heuristic Inspection & Redesign',
                        subtype: 'Case Study / Report',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'holistic',
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [],
                        holisticLevels: [
                            {
                                label: 'Exemplary',
                                points: 6,
                                desc: 'Accurately diagnoses three distinct Nielsen heuristics (e.g., Error Prevention, Help Users Recover from Errors, Recognition Rather Than Recall) and presents a coherent revised wireframe flow resolving every issue.'
                            },
                            {
                                label: 'Proficient',
                                points: 4,
                                desc: 'Identifies at least two valid heuristic violations and proposes practical wireframe fixes with minor hierarchy or labeling gaps.'
                            },
                            {
                                label: 'Developing',
                                points: 2,
                                desc: 'Misidentifies heuristics or offers superficial redesign notes that do not resolve the core usability failures.'
                            }
                        ],
                        rubricAttachmentId: null,
                        answerGuide: ''
                    }
                }
            ],
            // ILO3 (16 pts): UI Prototype & Visual Design Rubric — Points + Guide (8 pts Evaluating) + Analytic Rubric (8 pts Creating)
            2: [
                {
                    itemType: 'non_objective_task',
                    instruction: 'Scenario:\nA student grade-tracking dashboard places GPA, attendance alerts, and tuition balance in identically styled light-gray cards with uniform 12px text, equal spacing between unrelated sections, and low-contrast light-blue buttons on a white background.\n\nTask:\n1. Evaluate the dashboard using three Gestalt principles (Proximity, Similarity, and Visual Hierarchy) and WCAG color contrast guidelines.\n2. Prioritize the top three visual defects by impact on student comprehension and justify each ranking.',
                    points: 8,
                    cognitiveLevel: 'Evaluating',
                    details: {
                        title: 'Visual Hierarchy & Gestalt Accessibility Audit',
                        subtype: 'Case Study / Report',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'points_guide',
                        showAnswerGuide: true,
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [],
                        holisticLevels: [],
                        rubricAttachmentId: null,
                        answerGuide: '1. Correctly evaluates Proximity, Similarity, and Visual Hierarchy failures in the uniform card layout (3 pts).\n2. Accurately flags WCAG contrast failure on light-blue-on-white controls with concrete contrast ratio recommendation >= 4.5:1 (2 pts).\n3. Ranks top three defects with clear, user-centered justification tied to cognitive load and scanability (3 pts).'
                    }
                },
                {
                    itemType: 'non_objective_task',
                    instruction: 'Building on the student grade-tracking dashboard audit, create an interactive two-screen Figma UI prototype (Dashboard Overview + Course Detail Drawer) that demonstrates:\n1. Clear typographic and visual hierarchy applying Gestalt grouping.\n2. Accessible color palette meeting WCAG AA contrast standards.\n3. Functional interactive navigation state between summary cards and course details.',
                    points: 8,
                    cognitiveLevel: 'Creating',
                    details: {
                        title: 'Interactive Accessible Dashboard UI Prototype',
                        subtype: 'Diagram / Design',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'analytic',
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [
                            {
                                name: 'Gestalt Grouping & Visual Hierarchy',
                                description: 'Layout uses intentional spacing, typography scale, and alignment to guide user scanning.',
                                points: 4,
                                levels: [
                                    { label: 'Exemplary', desc: 'Information groups are immediately scannable with cohesive typography, clear focal points, and balanced whitespace.' },
                                    { label: 'Proficient', desc: 'Grouping and hierarchy are mostly clear with minor alignment or spacing inconsistencies.' },
                                    { label: 'Developing', desc: 'Visual elements compete for attention with weak grouping or cramped layout.' }
                                ]
                            },
                            {
                                name: 'Accessibility & Interactive Flow',
                                description: 'Color contrast meets WCAG AA and prototype transitions behave predictably.',
                                points: 4,
                                levels: [
                                    { label: 'Exemplary', desc: 'All text and controls meet WCAG AA contrast and screen transitions work smoothly with clear states.' },
                                    { label: 'Proficient', desc: 'Contrast is mostly accessible and primary interactions work with minor state omissions.' },
                                    { label: 'Developing', desc: 'Multiple contrast violations remain or interactive links are broken/incomplete.' }
                                ]
                            }
                        ],
                        holisticLevels: [],
                        rubricAttachmentId: null,
                        answerGuide: ''
                    }
                }
            ]
        }
    },

    BSCS315L: {
        CO1: {
            // ILO1 (3 pts): Objective-Type Written Exam — Enumeration (3 pts, Remembering)
            0: [
                {
                    itemType: 'enumeration',
                    instruction: 'Enumerate three primary states in the classic five-state operating system process lifecycle (excluding New and Terminated).',
                    points: 3,
                    cognitiveLevel: 'Remembering',
                    details: {
                        answers: ['Ready', 'Running', 'Waiting (or Blocked)'],
                        anyOrder: true,
                        pointsPerAnswer: 1
                    }
                }
            ],
            // ILO2 (6 pts): Virtual Memory Analysis Rubric — Analytic Rubric (Analyzing)
            1: [
                {
                    itemType: 'non_objective_task',
                    instruction: 'Scenario:\nA 32-bit operating system uses 4 KB pages (12-bit offset) and a single-level page table. A process accesses logical addresses 0x00002014 and 0x00003A00. Page 2 maps to frame 7 (valid), while Page 3 has valid bit = 0.\n\nTask:\n1. Decompose both logical addresses into page number and offset.\n2. Compute the physical address for 0x00002014 and explain the exact OS page-fault handling sequence triggered by 0x00003A00.',
                    points: 6,
                    cognitiveLevel: 'Analyzing',
                    details: {
                        title: 'Virtual Memory Address Translation & Page Fault Trace',
                        subtype: 'Practical / Lab Task',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'analytic',
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [
                            {
                                name: 'Address Decomposition & Translation',
                                description: 'Accurately extracts page numbers, offsets, and computes the physical address.',
                                points: 3,
                                levels: [
                                    { label: 'Exemplary', desc: 'Both page numbers, offsets, and physical address (0x00007014) are computed with clear work.' },
                                    { label: 'Proficient', desc: 'Correct method shown with one minor arithmetic or hexadecimal conversion error.' },
                                    { label: 'Developing', desc: 'Incorrect bit-splitting between page number and offset.' }
                                ]
                            },
                            {
                                name: 'Page-Fault Sequence Analysis',
                                description: 'Traces OS trap, disk fetch, page table update, and instruction restart accurately.',
                                points: 3,
                                levels: [
                                    { label: 'Exemplary', desc: 'Accurately traces trap to OS, frame allocation, backing-store read, page-table update, and restart.' },
                                    { label: 'Proficient', desc: 'Describes main steps of page fault handling but omits one intermediate step.' },
                                    { label: 'Developing', desc: 'Confuses page faults with segmentation faults or omits OS intervention.' }
                                ]
                            }
                        ],
                        holisticLevels: [],
                        rubricAttachmentId: null,
                        answerGuide: ''
                    }
                }
            ]
        }
    },

    BSCS331L: {
        CO1: {
            // ILO1 (3 pts): Objective-Type Written Exam — MC + Modified T/F + Identification
            0: [
                {
                    itemType: 'multiple_choice',
                    instruction: 'Which OSI layer is responsible for logical IP addressing and end-to-end packet routing across different networks?',
                    points: 1,
                    cognitiveLevel: 'Remembering',
                    details: {
                        choices: ['Data Link Layer', 'Network Layer', 'Transport Layer', 'Session Layer'],
                        answerKey: 'B'
                    }
                },
                {
                    itemType: 'true_false',
                    instruction: 'During TCP/IP encapsulation, a transport-layer segment is wrapped with an IP header to form a frame.',
                    points: 1,
                    cognitiveLevel: 'Understanding',
                    details: {
                        choices: ['True', 'False'],
                        answerKey: 'False',
                        tfModified: true,
                        correction: 'packet'
                    }
                },
                {
                    itemType: 'identification',
                    instruction: 'What forwarding technique divides data into discrete chunks that travel independently across shared links using header routing information?',
                    points: 1,
                    cognitiveLevel: 'Remembering',
                    details: {
                        choices: [],
                        answerKey: 'Packet switching',
                        acceptedAnswers: ['Packet switching', 'Packet-switching']
                    }
                }
            ],
            // ILO2 (6 pts): Subnetting & Wireshark Lab Rubric — Points + Guide (Applying)
            1: [
                {
                    itemType: 'non_objective_task',
                    instruction: 'Scenario:\nYour department is allocated 192.168.40.0/24 and needs two subnets: Lab A (60 hosts) and Admin (25 hosts).\n\nTask:\n1. Apply VLSM to assign the network address, subnet mask, usable host range, and broadcast address for both subnets without overlap.\n2. Given a TCP handshake capture showing SYN (seq=100) followed by SYN-ACK, state the expected acknowledgment number returned by the server and explain why UDP packets omit this handshake.',
                    points: 6,
                    cognitiveLevel: 'Applying',
                    details: {
                        title: 'VLSM Subnetting & TCP/UDP Handshake Analysis',
                        subtype: 'Practical / Lab Task',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'points_guide',
                        showAnswerGuide: true,
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [],
                        holisticLevels: [],
                        rubricAttachmentId: null,
                        answerGuide: '1. Lab A (/26, 255.255.255.192): 192.168.40.0, usable .1–.62, broadcast .63 (2 pts).\n2. Admin (/27, 255.255.255.224): 192.168.40.64, usable .65–.94, broadcast .95 (2 pts).\n3. Server ACK = 101; accurately explains UDP is connectionless for lower overhead/latency (2 pts).'
                    }
                }
            ]
        }
    },

    BSCS214L: {
        CO1: {
            // ILO1 (3 pts): Objective-Type Written Exam — MC (1 pt Remembering) + Matching (2 pts Understanding)
            0: [
                {
                    itemType: 'multiple_choice',
                    instruction: 'Which asymptotic notation represents a tight bound (both upper and lower bound) on an algorithm\'s growth rate?',
                    points: 1,
                    cognitiveLevel: 'Remembering',
                    details: {
                        choices: [
                            'Big-O (O)',
                            'Big-Omega (Ω)',
                            'Big-Theta (Θ)',
                            'Little-o (o)'
                        ],
                        answerKey: 'C'
                    }
                },
                {
                    itemType: 'matching',
                    instruction: 'Match each algorithmic pattern in Column A with its characteristic worst-case time complexity in Column B.',
                    points: 2,
                    cognitiveLevel: 'Understanding',
                    details: {
                        pairs: [
                            { prompt: 'Binary search on a sorted array of n elements', answer: 'O(log n)' },
                            { prompt: 'Mergesort dividing and merging n elements', answer: 'O(n log n)' }
                        ],
                        distractors: ['O(2^n)'],
                        pointsPerPair: 1
                    }
                }
            ],
            // ILO2 (6 pts) stays as uploaded BSCS214L_Project_Rubric.pdf (referenced by Program Head comment)
            // ILO3 (16 pts): Algorithm Trade-Off Design Rubric — Points + Guide (8 pts Evaluating) + Analytic Rubric (8 pts Creating)
            2: [
                {
                    itemType: 'non_objective_task',
                    instruction: 'Scenario:\nAn embedded telemetry service with a strict 64 KB stack limit must traverse nested sensor trees up to 10,000 levels deep.\n\nTask:\n1. Evaluate recursive versus iterative traversal approaches in terms of time complexity, call-stack memory overhead, and failure risk.\n2. Recommend the safer approach and justify when recursion remains preferable despite stack overhead.',
                    points: 8,
                    cognitiveLevel: 'Evaluating',
                    details: {
                        title: 'Recursion vs. Iteration Space-Time Trade-Off Evaluation',
                        subtype: 'Case Study / Report',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'points_guide',
                        showAnswerGuide: true,
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [],
                        holisticLevels: [],
                        rubricAttachmentId: null,
                        answerGuide: '1. Compares O(n) time and O(h) call-stack space vs. explicit heap stack with accurate overflow risk analysis at depth 10,000 (3 pts).\n2. Recommends iterative traversal with explicit stack for the 64 KB constraint (2 pts).\n3. Justifies when recursion is preferable (shallow/balanced trees, readability, divide-and-conquer clarity) (3 pts).'
                    }
                },
                {
                    itemType: 'non_objective_task',
                    instruction: 'Design a hybrid sorting strategy tailored to a logistics ledger where 90% of incoming batches are nearly sorted, while 10% arrive in arbitrary order and contain up to 500,000 records.\n\nDeliverables:\n1. Specify the threshold and combination of sorting algorithms used.\n2. Provide clear pseudocode and analyze best-case, average-case, and worst-case behavior.',
                    points: 8,
                    cognitiveLevel: 'Creating',
                    details: {
                        title: 'Hybrid Sorting Strategy Design for Nearly-Sorted Data',
                        subtype: 'Practical / Lab Task',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'analytic',
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [
                            {
                                name: 'Algorithm Architecture & Pseudocode',
                                description: 'Combines an O(n log n) divide-and-conquer sort with an adaptive sort cleanly.',
                                points: 4,
                                levels: [
                                    { label: 'Exemplary', desc: 'Hybrid strategy (e.g., Mergesort/Quicksort + Insertion Sort cutoff or Timsort-style runs) is complete, bug-free, and handles both nearly-sorted and random batches.' },
                                    { label: 'Proficient', desc: 'Design combines appropriate algorithms with minor edge-case or threshold gaps in pseudocode.' },
                                    { label: 'Developing', desc: 'Relies on a single non-adaptive sort or contains flawed partitioning/merging logic.' }
                                ]
                            },
                            {
                                name: 'Complexity & Trade-Off Justification',
                                description: 'Accurately proves best-, average-, and worst-case time and space guarantees.',
                                points: 4,
                                levels: [
                                    { label: 'Exemplary', desc: 'Correctly derives O(n) near-sorted performance, O(n log n) worst-case guarantee, and justifies auxiliary memory cost.' },
                                    { label: 'Proficient', desc: 'States complexity bounds accurately but gives brief justification for the cutoff choice.' },
                                    { label: 'Developing', desc: 'Complexity claims are unsupported or misstated for worst-case inputs.' }
                                ]
                            }
                        ],
                        holisticLevels: [],
                        rubricAttachmentId: null,
                        answerGuide: ''
                    }
                }
            ]
        },
        CO2: {
            // ILO1 (3 pts) stays as uploaded BSCS214L_Midterm_Exam_PartA.pdf (referenced by Program Head comment)
            // ILO2 (6 pts): Data Structures Implementation Rubric — Points + Guide (3 pts Applying) + Holistic Rubric (3 pts Analyzing)
            1: [
                {
                    itemType: 'non_objective_task',
                    instruction: 'Implement a modular doubly linked list insertAfter(node, value) and deleteNode(node) operation in pseudocode or C++/Java that safely handles empty lists, single-node lists, and head/tail boundaries.',
                    points: 3,
                    cognitiveLevel: 'Applying',
                    details: {
                        title: 'Pointer-Based Linked List Boundary Implementation',
                        subtype: 'Practical / Lab Task',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'points_guide',
                        showAnswerGuide: true,
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [],
                        holisticLevels: [],
                        rubricAttachmentId: null,
                        answerGuide: '1. Updates prev and next pointers in the correct order without losing references (1.5 pts -> round to 2 pts for clean pointer updates).\n2. Properly guards null/empty list, head, tail, and single-node edge cases (1 pt).'
                    }
                },
                {
                    itemType: 'non_objective_task',
                    instruction: 'Analyze separate chaining versus open addressing (linear probing) for a hash table operating at load factors α = 0.5 and α = 0.85. Explain primary clustering, cache locality, and resizing thresholds.',
                    points: 3,
                    cognitiveLevel: 'Analyzing',
                    details: {
                        title: 'Hash Collision Resolution Trade-Off Analysis',
                        subtype: 'Case Study / Report',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'holistic',
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [],
                        holisticLevels: [
                            { label: 'Exemplary', points: 3, desc: 'Thoroughly compares lookup/insert degradation at α = 0.5 and α = 0.85, explaining primary clustering, pointer overhead, cache locality, and rehashing triggers.' },
                            { label: 'Proficient', points: 2, desc: 'Accurately contrasts chaining and linear probing at different load factors with minor omissions on cache locality or rehashing.' },
                            { label: 'Developing', points: 1, desc: 'Only defines the two strategies without analyzing load-factor trade-offs.' }
                        ],
                        rubricAttachmentId: null,
                        answerGuide: ''
                    }
                }
            ]
            // ILO3 (16 pts) stays as uploaded BSCS214L_Performance_Rubric.pdf
        }
    },

    BSCS222L: {
        CO1: {
            // ILO1 (3 pts) stays as uploaded BSCS222L_Midterm_Exam_PartA.pdf (referenced by Program Head comment)
            // ILO2 (6 pts) stays as uploaded BSCS222L_Project_Rubric.pdf
            // ILO3 (16 pts): Mathematical Proof Evaluation Rubric — Points + Guide (8 pts Evaluating) + Analytic Rubric (8 pts Creating)
            2: [
                {
                    itemType: 'non_objective_task',
                    instruction: 'Evaluate the classic flawed induction proof claiming "All horses have the same color" (base case n = 1, inductive step assuming any k horses share a color and overlapping two subsets of size k inside k + 1 horses).\n\nTask:\n1. Identify the exact value of k where the inductive step breaks down.\n2. Explain why the overlap assumption fails and how this violates the principle of mathematical induction.',
                    points: 8,
                    cognitiveLevel: 'Evaluating',
                    details: {
                        title: 'Flawed Mathematical Induction Critique',
                        subtype: 'Case Study / Report',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'points_guide',
                        showAnswerGuide: true,
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [],
                        holisticLevels: [],
                        rubricAttachmentId: null,
                        answerGuide: '1. Pinpoints transition from k = 1 to k + 1 = 2 as the invalid step (3 pts).\n2. Shows that the two subsets of size 1 are disjoint (empty intersection), invalidating transitivity of color (3 pts).\n3. Explains why P(k) -> P(k+1) must hold for every integer k >= base case (2 pts).'
                    }
                },
                {
                    itemType: 'non_objective_task',
                    instruction: 'Formulate a complete proof by mathematical induction for the following statement:\nFor every integer n >= 1, 7^n - 1 is divisible by 6.\n\nClearly label your Base Case, Inductive Hypothesis, and Inductive Step with algebraic justification.',
                    points: 8,
                    cognitiveLevel: 'Creating',
                    details: {
                        title: 'Divisibility Proof by Mathematical Induction',
                        subtype: 'Essay / Written Response',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'analytic',
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [
                            {
                                name: 'Base Case & Inductive Hypothesis',
                                description: 'Correctly verifies n = 1 and states the inductive assumption for arbitrary k >= 1.',
                                points: 3,
                                levels: [
                                    { label: 'Exemplary', desc: 'Verifies 7^1 - 1 = 6 = 6(1) and explicitly assumes 7^k - 1 = 6m for some integer m.' },
                                    { label: 'Proficient', desc: 'Verifies base case but states the inductive hypothesis informally.' },
                                    { label: 'Developing', desc: 'Omits base case verification or assumes the conclusion for all k.' }
                                ]
                            },
                            {
                                name: 'Inductive Step & Logical Rigor',
                                description: 'Manipulates 7^(k+1) - 1 algebraically using the hypothesis to show divisibility by 6.',
                                points: 5,
                                levels: [
                                    { label: 'Exemplary', desc: 'Rewrites 7^(k+1) - 1 = 7(7^k - 1) + 6 = 6(7m + 1) with clear integer closure justification and concluding statement.' },
                                    { label: 'Proficient', desc: 'Correct algebraic flow with minor missing justification for integer closure.' },
                                    { label: 'Developing', desc: 'Circular reasoning or algebraic errors prevent completing the step.' }
                                ]
                            }
                        ],
                        holisticLevels: [],
                        rubricAttachmentId: null,
                        answerGuide: ''
                    }
                }
            ]
        },
        CO2: {
            // ILO1 (3 pts): Objective-Type Written Exam — MC (1 pt Remembering) + Matching (2 pts Understanding)
            0: [
                {
                    itemType: 'multiple_choice',
                    instruction: 'According to the Handshaking Lemma, the sum of the degrees of all vertices in any undirected graph is equal to:',
                    points: 1,
                    cognitiveLevel: 'Remembering',
                    details: {
                        choices: [
                            'The number of edges |E|',
                            'Twice the number of edges 2|E|',
                            'The number of vertices |V| minus 1',
                            'The product |V| × |E|'
                        ],
                        answerKey: 'B'
                    }
                },
                {
                    itemType: 'matching',
                    instruction: 'Match each graph property in Column A with its correct characterization in Column B.',
                    points: 2,
                    cognitiveLevel: 'Understanding',
                    details: {
                        pairs: [
                            { prompt: 'Graph isomorphism', answer: 'A bijection between vertex sets that preserves all edge adjacencies' },
                            { prompt: 'Degree sequence', answer: 'The non-increasing list of vertex degrees in a graph' }
                        ],
                        distractors: ['A path that visits every edge twice'],
                        pointsPerPair: 1
                    }
                }
            ]
            // ILO2 (6 pts) stays as uploaded BSCS222L_Project_Rubric.pdf (referenced by Program Head comment)
            // ILO3 (16 pts) stays as uploaded BSCS222L_Performance_Rubric.pdf
        }
    },

    BSCS324L: {
        CO1: {
            // ILO1 (3 pts): Objective-Type Written Exam — MC (1 pt Remembering) + Matching (2 pts Understanding)
            0: [
                {
                    itemType: 'multiple_choice',
                    instruction: 'Which Agile ceremony focuses specifically on inspecting team processes and identifying actionable improvements for the next sprint?',
                    points: 1,
                    cognitiveLevel: 'Remembering',
                    details: {
                        choices: [
                            'Sprint Review',
                            'Daily Stand-up',
                            'Sprint Retrospective',
                            'Backlog Refinement'
                        ],
                        answerKey: 'C'
                    }
                },
                {
                    itemType: 'matching',
                    instruction: 'Match each backlog prioritization or software quality concept in Column A with its primary purpose in Column B.',
                    points: 2,
                    cognitiveLevel: 'Understanding',
                    details: {
                        pairs: [
                            { prompt: 'MoSCoW prioritization', answer: 'Categorizes requirements into Must, Should, Could, and Won\'t have' },
                            { prompt: 'WSJF (Weighted Shortest Job First)', answer: 'Sequences features by dividing Cost of Delay by job duration' }
                        ],
                        distractors: ['Measures cyclomatic complexity of database triggers'],
                        pointsPerPair: 1
                    }
                }
            ],
            // ILO2 (6 pts) stays as uploaded BSCS324L_Project_Rubric.pdf (referenced by Program Head comment)
            // ILO3 (16 pts): Code Quality & Refactoring Rubric — Points + Guide (8 pts Evaluating) + Analytic Rubric (8 pts Creating)
            2: [
                {
                    itemType: 'non_objective_task',
                    instruction: 'Scenario:\nA static analysis report on a legacy OrderProcessor service flags cyclomatic complexity of 42 in processCheckout(), 34% duplicated payment validation logic across three modules, and direct SQL queries embedded in UI controllers.\n\nTask:\nEvaluate these static analysis findings and prioritize the top three refactoring targets by business risk, maintainability impact, and regression danger.',
                    points: 8,
                    cognitiveLevel: 'Evaluating',
                    details: {
                        title: 'Static Analysis Audit & Technical Debt Prioritization',
                        subtype: 'Case Study / Report',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'points_guide',
                        showAnswerGuide: true,
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [],
                        holisticLevels: [],
                        rubricAttachmentId: null,
                        answerGuide: '1. Explains security/coupling risk of SQL in controllers and why it ranks highest (3 pts).\n2. Evaluates maintenance/bug-amplification risk of cyclomatic complexity 42 in checkout flow (3 pts).\n3. Assesses duplication impact and sequences remediation with regression test safeguards (2 pts).'
                    }
                },
                {
                    itemType: 'non_objective_task',
                    instruction: 'Formulate an architectural refactoring proposal for the OrderProcessor service citing established Fowler refactoring patterns (e.g., Extract Method, Replace Conditional with Polymorphism, Introduce Parameter Object) and a safe incremental rollout plan.',
                    points: 8,
                    cognitiveLevel: 'Creating',
                    details: {
                        title: 'Architectural Refactoring Proposal',
                        subtype: 'Case Study / Report',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'analytic',
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [
                            {
                                name: 'Refactoring Pattern Selection',
                                description: 'Maps each code smell to specific, well-justified Fowler refactoring patterns.',
                                points: 4,
                                levels: [
                                    { label: 'Exemplary', desc: 'Cites accurate refactoring patterns for every major smell and shows clean target module boundaries.' },
                                    { label: 'Proficient', desc: 'Applies appropriate patterns to most smells with minor structural gaps.' },
                                    { label: 'Developing', desc: 'Suggests vague rewrites without citing concrete refactoring patterns.' }
                                ]
                            },
                            {
                                name: 'Incremental Safety & Verification Plan',
                                description: 'Ensures behavior preservation through characterization tests and staged deployment.',
                                points: 4,
                                levels: [
                                    { label: 'Exemplary', desc: 'Includes characterization tests, small reversible commits, and measurable post-refactoring quality gates.' },
                                    { label: 'Proficient', desc: 'Includes testing steps but lacks clear staged rollback or quality metrics.' },
                                    { label: 'Developing', desc: 'Proposes a risky big-bang rewrite with no verification strategy.' }
                                ]
                            }
                        ],
                        holisticLevels: [],
                        rubricAttachmentId: null,
                        answerGuide: ''
                    }
                }
            ]
        }
        // CO2 stays uploaded PDFs (BSCS324L_Midterm_Exam_PartA.pdf, BSCS324L_Project_Rubric.pdf, BSCS324L_Performance_Rubric.pdf)
    },

    BSCS221L: {
        CO1: {
            // ILO1 (3 pts): Objective-Type Written Exam — Enumeration (3 pts, Remembering)
            0: [
                {
                    itemType: 'enumeration',
                    instruction: 'Enumerate three core pillars of Object-Oriented Programming in Java that promote modularity, code reuse, and dynamic method dispatch.',
                    points: 3,
                    cognitiveLevel: 'Remembering',
                    details: {
                        answers: ['Encapsulation', 'Inheritance', 'Polymorphism'],
                        anyOrder: true,
                        pointsPerAnswer: 1
                    }
                }
            ],
            // ILO2 (6 pts): Encapsulation & Modular Lab Rubric — Analytic Rubric (6 pts, Applying) with 3-level matrix
            1: [
                {
                    itemType: 'non_objective_task',
                    instruction: 'Scenario:\nA legacy Java billing class exposes its customer balance, discount rate, and invoice list as public mutable fields, causing external classes to apply negative balances and bypass audit logging.\n\nTask:\n1. Refactor the class using proper access modifiers, defensive validation in mutators, and an immutable view of invoices.\n2. Extract a PricingPolicy interface so seasonal and loyalty discount strategies can be swapped without modifying the BillingAccount class.\n3. Briefly justify how your refactored structure reduces coupling.',
                    points: 6,
                    cognitiveLevel: 'Applying',
                    details: {
                        title: 'Java Billing Class Encapsulation & Interface Refactoring',
                        subtype: 'Practical / Lab Task',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'analytic',
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [
                            {
                                name: 'Access Control & Encapsulation',
                                description: 'Protects internal state with private fields, validated setters, and defensive copies.',
                                points: 2,
                                levels: [
                                    { label: 'Exemplary', desc: 'All mutable fields are private, invariants reject invalid balances, and invoice collections are exposed safely.' },
                                    { label: 'Proficient', desc: 'Fields are private with basic getters/setters, though one validation or collection leak remains.' },
                                    { label: 'Developing', desc: 'Critical fields remain public or mutators allow invalid negative states.' }
                                ]
                            },
                            {
                                name: 'Interface Abstraction & Decoupling',
                                description: 'Defines and injects a cohesive PricingPolicy interface separating discount rules from billing state.',
                                points: 2,
                                levels: [
                                    { label: 'Exemplary', desc: 'Clean PricingPolicy interface with at least two interchangeable implementations injected cleanly.' },
                                    { label: 'Proficient', desc: 'Interface is defined and used, but concrete implementations remain partially coupled.' },
                                    { label: 'Developing', desc: 'No interface abstraction or discount logic stays hardcoded in conditionals.' }
                                ]
                            },
                            {
                                name: 'Modular Design Justification',
                                description: 'Explains maintainability and coupling gains clearly using OOP terminology.',
                                points: 2,
                                levels: [
                                    { label: 'Exemplary', desc: 'Concise, accurate rationale linking encapsulation and interface segregation to testability and change isolation.' },
                                    { label: 'Proficient', desc: 'Identifies general benefits of encapsulation with minor terminology gaps.' },
                                    { label: 'Developing', desc: 'Justification is missing or repeats code syntax without explaining design impact.' }
                                ]
                            }
                        ],
                        holisticLevels: [],
                        rubricAttachmentId: null,
                        answerGuide: ''
                    }
                }
            ]
            // ILO3 (16 pts) stays as uploaded BSCS221L_Performance_Rubric.pdf
        },
        CO2: {
            // ILO1 (3 pts): Objective-Type Assessment — Matching Type (3 pts, Understanding)
            0: [
                {
                    itemType: 'matching',
                    instruction: 'Match each Java exception handling, Collections, or I/O stream component in Column A with its primary characteristic in Column B.',
                    points: 3,
                    cognitiveLevel: 'Understanding',
                    details: {
                        pairs: [
                            { prompt: 'Checked Exception (e.g., IOException)', answer: 'Must be caught in a try-catch block or declared with throws at compile time' },
                            { prompt: 'HashMap<K, V>', answer: 'Stores unique key-value pairs with average O(1) lookup without preserving insertion order' },
                            { prompt: 'BufferedReader', answer: 'Wraps a character stream to read text lines efficiently using an internal buffer' }
                        ],
                        distractors: ['Automatically serializes every object into a relational SQL table'],
                        pointsPerPair: 1
                    }
                }
            ],
            // ILO2 (6 pts): Collections & Exception Lab Rubric — Holistic Rubric (6 pts, Analyzing)
            1: [
                {
                    itemType: 'non_objective_task',
                    instruction: 'Scenario:\nA Java CSV grade processor reads student scores into an ArrayList, parses integers inside a Stream pipeline without handling malformed rows, and silently catches broad Exception objects with an empty catch block.\n\nTask:\n1. Analyze two failure modes caused by the unchecked parsing logic and swallowed exceptions.\n2. Rewrite the processing pipeline using Java Collections/Streams and a custom InvalidGradeRecordException so valid records aggregate cleanly while malformed rows are logged with line numbers.',
                    points: 6,
                    cognitiveLevel: 'Analyzing',
                    details: {
                        title: 'Java Streams & Exception Handling Failure Analysis',
                        subtype: 'Practical / Lab Task',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'holistic',
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [],
                        holisticLevels: [
                            {
                                label: 'Exemplary',
                                points: 6,
                                desc: 'Accurately diagnoses both NumberFormatException pipeline termination and silent data-loss risks, and delivers a clean Collections/Stream solution with custom exception handling and per-line fault reporting.'
                            },
                            {
                                label: 'Proficient',
                                points: 4,
                                desc: 'Identifies the primary failure modes and implements working exception handling with Collections/Streams, though edge cases or custom exception context are partially incomplete.'
                            },
                            {
                                label: 'Developing',
                                points: 2,
                                desc: 'Analysis is superficial or rewritten code still catches generic Exception without isolating malformed rows.'
                            }
                        ],
                        rubricAttachmentId: null,
                        answerGuide: ''
                    }
                }
            ]
            // ILO3 (16 pts) stays as uploaded BSCS221L_Performance_Rubric.pdf
        }
    },

    BSCS223L: {
        CO1: {
            // ILO1 (3 pts): Objective-Type Written Exam — MC + Modified T/F + Identification
            0: [
                {
                    itemType: 'multiple_choice',
                    instruction: 'In React, what happens when a useEffect hook returns a cleanup function?',
                    points: 1,
                    cognitiveLevel: 'Remembering',
                    details: {
                        choices: [
                            'React skips running the effect on initial mount',
                            'React invokes the cleanup before re-running the effect and when the component unmounts',
                            'React permanently caches the component state in localStorage',
                            'React converts the component into a class component automatically'
                        ],
                        answerKey: 'B'
                    }
                },
                {
                    itemType: 'true_false',
                    instruction: 'A JSON Web Token (JWT) requires the Express server to look up an in-memory session table on every API request in order to verify its signature.',
                    points: 1,
                    cognitiveLevel: 'Understanding',
                    details: {
                        choices: ['True', 'False'],
                        answerKey: 'False',
                        tfModified: true,
                        correction: 'verifies the cryptographic signature statelessly using the signing secret or public key'
                    }
                },
                {
                    itemType: 'identification',
                    instruction: 'Which idempotent HTTP request method is used in REST APIs to completely replace an existing resource at a specific URI?',
                    points: 1,
                    cognitiveLevel: 'Remembering',
                    details: {
                        choices: [],
                        answerKey: 'PUT',
                        acceptedAnswers: ['PUT', 'HTTP PUT']
                    }
                }
            ],
            // ILO2 (6 pts): REST API Implementation Lab Rubric — Analytic Rubric (3-level matrix)
            1: [
                {
                    itemType: 'non_objective_task',
                    instruction: 'Scenario:\nA React task-board client updates a task status optimistically, but the Express API currently returns HTTP 200 for validation failures and lacks consistent error payloads, causing UI state to drift out of sync with the database.\n\nTask:\n1. Implement a PATCH /api/tasks/:id Express endpoint with input validation, proper HTTP status codes (200, 400, 404), and structured JSON error responses.\n2. Update the React state hook to reconcile server responses and roll back optimistic updates if the API request fails.',
                    points: 6,
                    cognitiveLevel: 'Applying',
                    details: {
                        title: 'Express REST Endpoint & React State Synchronization',
                        subtype: 'Practical / Lab Task',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'analytic',
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [
                            {
                                name: 'REST Semantics & Status Codes',
                                description: 'Uses accurate HTTP verbs, status codes, and consistent JSON response shapes.',
                                points: 2,
                                levels: [
                                    { label: 'Exemplary', desc: 'PATCH endpoint returns 200 on success, 400 on invalid input, and 404 when missing, with clean JSON payloads.' },
                                    { label: 'Proficient', desc: 'Endpoint works for valid requests but mixes one error status code or response format.' },
                                    { label: 'Developing', desc: 'Returns 200 for errors or omits request validation.' }
                                ]
                            },
                            {
                                name: 'React Client State Reconciliation',
                                description: 'Synchronizes client state with API responses and rolls back cleanly on failure.',
                                points: 2,
                                levels: [
                                    { label: 'Exemplary', desc: 'Optimistic update reconciles with server payload and reliably restores prior state on network/4xx failure.' },
                                    { label: 'Proficient', desc: 'Updates state on success and displays error message, with minor stale-state edge cases.' },
                                    { label: 'Developing', desc: 'Client state diverges from server state after failed requests.' }
                                ]
                            },
                            {
                                name: 'Error Handling & Code Structure',
                                description: 'Separates route handlers, validation logic, and client fetch helpers cleanly.',
                                points: 2,
                                levels: [
                                    { label: 'Exemplary', desc: 'Modular middleware/controller separation with clear try/catch error boundaries and zero unhandled rejections.' },
                                    { label: 'Proficient', desc: 'Mostly organized with minor duplication in error checks.' },
                                    { label: 'Developing', desc: 'Unhandled promise rejections or monolithic route code.' }
                                ]
                            }
                        ],
                        holisticLevels: [],
                        rubricAttachmentId: null,
                        answerGuide: ''
                    }
                }
            ]
            // ILO3 (16 pts) stays uploaded PDF
        },
        CO2: {
            // ILO1 (3 pts): Objective-Type Assessment — Matching Type (Understanding)
            0: [
                {
                    itemType: 'matching',
                    instruction: 'Match each cloud deployment or observability concept in Column A with its primary operational role in Column B.',
                    points: 3,
                    cognitiveLevel: 'Understanding',
                    details: {
                        pairs: [
                            { prompt: 'Canary Release', answer: 'Routes a small percentage of live traffic to a new version before full rollout' },
                            { prompt: 'Structured JSON Logging', answer: 'Emits machine-parseable log fields for fast filtering and root-cause correlation' },
                            { prompt: 'Feature Flag', answer: 'Toggles application behavior at runtime without redeploying build artifacts' }
                        ],
                        distractors: ['Compiles JSX templates directly into browser CSS stylesheets'],
                        pointsPerPair: 1
                    }
                }
            ],
            // ILO2 (6 pts): Cloud Observability Lab Rubric — Holistic Rubric (Analyzing)
            1: [
                {
                    itemType: 'non_objective_task',
                    instruction: 'Scenario:\nAfter deploying v2.4 of a Node.js web service, p95 API latency jumped from 120 ms to 2.8 seconds during peak traffic while CPU utilization stayed below 35%. Structured logs show repeated database connection-pool timeout warnings alongside rising 503 responses.\n\nTask:\n1. Analyze the metrics and structured logs to isolate the primary bottleneck and rule out compute saturation.\n2. Propose two concrete observability alerts and remediation actions to prevent recurrence.',
                    points: 6,
                    cognitiveLevel: 'Analyzing',
                    details: {
                        title: 'Production Latency & Connection-Pool Observability Analysis',
                        subtype: 'Case Study / Report',
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod: 'holistic',
                        scaleLevels: 3,
                        rubricRef: null,
                        criteria: [],
                        holisticLevels: [
                            {
                                label: 'Exemplary',
                                points: 6,
                                desc: 'Correctly correlates low CPU + p95 spike + pool timeout warnings to I/O/DB connection exhaustion, and specifies actionable SLO alerts (pool saturation, p95 threshold) plus pooling/query fixes.'
                            },
                            {
                                label: 'Proficient',
                                points: 4,
                                desc: 'Identifies database connection bottleneck accurately and recommends reasonable monitoring checks, though alert thresholds or remediation steps lack precision.'
                            },
                            {
                                label: 'Developing',
                                points: 2,
                                desc: 'Misattributes the bottleneck to CPU scaling or provides generic logging advice disconnected from the incident metrics.'
                            }
                        ],
                        rubricAttachmentId: null,
                        answerGuide: ''
                    }
                }
            ]
            // ILO3 (16 pts) stays uploaded PDF
        }
    }
};
