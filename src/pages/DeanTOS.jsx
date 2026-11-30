import Skeleton from "../layouts/Skeleton.jsx";
import Header from "../components/Header.jsx";
import SideNavigation from "../components/SideNavigation.jsx";
import DeanTOSCoursesTable from "../components/DeanTOSCoursesTable.jsx";
import { DEAN } from "../constants/users.js";

const DeanTOS = () => {
    return (
        <Skeleton
            header={<Header role="Dean" department={DEAN.department} name={DEAN.header} />}
            content={<DeanTOSCoursesTable />}
            nav={<SideNavigation mode="dean" />}
        />
    );
};

export default DeanTOS;
